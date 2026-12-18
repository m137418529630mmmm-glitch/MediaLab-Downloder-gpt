//! New versions of MediaLab Downloader from GitHub, always on: right after the
//! program opens it looks for a newer release; when there is one it is
//! downloaded, checked (signature of the release + SHA-256) and installed silently, and the program
//! starts again by itself. While the program stays open it looks again every
//! few hours (then it waits until no download is running).
//! Help > Check for updates does the same at once in a window of its own
//! "checking…", "this is the newest version", or the download of
//! the new one with its progress, then its setup runs in front of the user.

use swiftget_engine::sync::LockOk;
use crate::i18n::{t, tf};
use crate::message;
use crate::{open_window, Ctx, Ui, UpdateDialog};
use slint::ComponentHandle;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use swiftget_engine::{selfupdate, Manager, Status};

/// one check / download at a time (automatic or from the menu)
static BUSY: AtomicBool = AtomicBool::new(false);

fn update_dir() -> PathBuf {
    swiftget_engine::default_data_dir().join("update")
}

fn downloading(mgr: &Manager) -> bool {
    mgr.snapshot()
        .iter()
        .any(|v| matches!(v.status, Status::Connecting | Status::Downloading | Status::Assembling))
}

fn apply_as(setup: PathBuf, sha256: String, visible: bool) {
    match selfupdate::run_installer(&setup, &sha256, visible) {
        Ok(()) => {
            let _ = slint::quit_event_loop();
        }
        Err(e) => message(&tf("Could not start the update:\n\n{}", &[&format!("{e:#}")])),
    }
}

pub fn spawn(ui: &Ui) {
    let ctx = &ui.ctx;
    // leftovers of an update that is installed now
    if let Ok(rd) = std::fs::read_dir(update_dir()) {
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.contains(&format!("-{}.", selfupdate::current())) || name.ends_with(".download") {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    if let Ok(t) = std::fs::read_to_string(update_dir().join("tries.txt")) {
        let v = t.split(' ').next().unwrap_or_default().to_string();
        if !selfupdate::is_newer(&v, selfupdate::current()) {
            // that version (or a newer one) is what runs now
            let _ = std::fs::remove_file(update_dir().join("tries.txt"));
        }
    }
    if !selfupdate::installed() {
        return; // a portable copy: there is no installation to update
    }
    let mgr = ctx.mgr.clone();
    let updater_weak = ui.updater.clone();
    let ctx_bg = ui.ctx.clone();
    ctx.rt.spawn(async move {
        // On Windows startup (--background in tray), Wi-Fi/Ethernet may take
        // 10-60s to come up. Retry briefly on network errors so the user gets
        // the update popup right after booting without opening the main window.
        let boot_waits = [5u64, 15, 30, 60, 120];
        for wait in boot_waits {
            tokio::time::sleep(Duration::from_secs(wait)).await;
            let client = mgr.client();
            match selfupdate::check(&client).await {
                Ok(Some(rel)) => {
                    if tries_of(&rel.version) < 2 {
                        let u = updater_weak.clone();
                        let c = ctx_bg.clone();
                        let _ = slint::invoke_from_event_loop(move || {
                            check_now_with(u, c);
                        });
                        return;
                    }
                    break;
                }
                Ok(None) => break, // connected & already up to date
                Err(_) => continue, // network not ready yet after boot; retry
            }
        }
        loop {
            tokio::time::sleep(Duration::from_secs(6 * 3600)).await;
            if !BUSY.swap(true, Ordering::SeqCst) {
                let started = round(&mgr, false).await;
                BUSY.store(false, Ordering::SeqCst);
                if started {
                    return;
                }
            }
        }
    });
}

/// How many times the setup of `version` was started already (it closes
/// the program and should open the new version again; when the program
/// opens as the old version again, that setup did not get through).
fn tries_of(version: &str) -> u32 {
    std::fs::read_to_string(update_dir().join("tries.txt"))
        .ok()
        .and_then(|t| {
            let (v, n) = t.trim().split_once(' ')?;
            (v == version).then(|| n.parse().ok()).flatten()
        })
        .unwrap_or(0)
}

fn count_try(version: &str) {
    let n = tries_of(version) + 1;
    let _ = std::fs::create_dir_all(update_dir());
    let _ = std::fs::write(update_dir().join("tries.txt"), format!("{version} {n}"));
}

/// One check. true = the installer was started.
async fn round(mgr: &Arc<Manager>, at_start: bool) -> bool {
    let client = mgr.client();
    let Ok(Some(rel)) = selfupdate::check(&client).await else {
        return false;
    };
    let Ok(setup) = selfupdate::download(&client, &rel, &update_dir()).await else {
        return false;
    };
    // later checks never cut a running download short; at start the
    // downloads simply go on after the update
    if !at_start {
        while downloading(mgr) {
            tokio::time::sleep(Duration::from_secs(30)).await;
        }
    }
    let sha = rel.sha256.clone();
    let tries = tries_of(&rel.version);
    if tries >= 2 {
        // twice started and still the old version here: no more closing the
        // program by itself; Help > Check for updates installs it in front of
        // the user (and shows why it can't)
        crate::note(&format!("update {} did not install after {tries} tries; waiting for the user", rel.version));
        return false;
    }
    count_try(&rel.version);
    let version = rel.version.clone();
    let _ = slint::invoke_from_event_loop(move || {
        crate::note(&format!("installing update {version} (try {})", tries + 1));
        // its small progress window shows: the program closing by itself
        // without it looked like a crash
        apply_as(setup, sha, true)
    });
    true
}

/// What the update window shows: written by the check / download (async
/// side), copied to the window by a timer on the UI thread.
#[derive(Clone, Default)]
struct Shown {
    state: i32,
    heading: String,
    detail: String,
    progress: f32,
    /// downloaded and checked: run this setup (path, sha256)
    install: Option<(PathBuf, String)>,
    done: bool,
}

thread_local! {
    static WINDOW_TIMER: slint::Timer = slint::Timer::default();
}

fn size_text(n: u64) -> String {
    let mb = n as f64 / (1024.0 * 1024.0);
    format!("{mb:.1} MB")
}

/// Help > Check for updates: look now instead of waiting for the next check,
/// in the update window.
pub fn check_now(ui: &Ui) {
    check_now_with(ui.updater.clone(), ui.ctx.clone());
}

fn check_now_with(updater: slint::Weak<UpdateDialog>, ctx: Ctx) {
    let Some(d) = updater.upgrade() else { return };
    open_window!(d);
    let set = |state: i32, heading: String, detail: String| {
        d.set_state(state);
        d.set_heading(heading.into());
        d.set_detail(detail.into());
        d.set_progress(-1.0);
    };
    if BUSY.swap(true, Ordering::SeqCst) {
        set(0, t("A new version is being prepared. It is installed by itself when it is ready."), String::new());
        return;
    }
    set(0, t("Checking for updates…"), tf("This is version {}.", &[&selfupdate::current()]));
    let shared = Arc::new(std::sync::Mutex::new(Shown { state: 0, progress: -1.0, ..Default::default() }));
    {
        // UI thread: show what the async side wrote
        let (shared, weak) = (shared.clone(), d.as_weak());
        WINDOW_TIMER.with(|timer| {
            timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
                let now = shared.lock_ok().clone();
                if let Some(d) = weak.upgrade() {
                    if now.state != 0 || !now.heading.is_empty() {
                        d.set_state(now.state);
                        d.set_heading(now.heading.clone().into());
                        d.set_detail(now.detail.clone().into());
                        d.set_progress(now.progress);
                    }
                }
                if let Some((setup, sha)) = shared.lock_ok().install.take() {
                    apply_as(setup, sha, true);
                }
                if now.done {
                    WINDOW_TIMER.with(|t| t.stop());
                }
            });
        });
    }
    let tell = move |shared: &std::sync::Mutex<Shown>, state: i32, heading: String, detail: String, progress: f32| {
        let mut s = shared.lock_ok();
        s.state = state;
        s.heading = heading;
        // a long address in an error has no place to break: the window
        // became wider than the screen
        s.detail = crate::breakable(&detail);
        s.progress = progress;
    };
    let client = ctx.mgr.client();
    ctx.rt.spawn(async move {
        let finish = |shared: &std::sync::Mutex<Shown>| {
            BUSY.store(false, Ordering::SeqCst);
            shared.lock_ok().done = true;
        };
        let rel = match selfupdate::check(&client).await {
            Err(e) => {
                tell(&shared, 4, t("Could not check for updates"), format!("{e:#}"), -1.0);
                return finish(&shared);
            }
            Ok(None) => {
                tell(&shared, 1, t("MediaLab Downloader is up to date"), tf("Version {} is the newest version.", &[&selfupdate::current()]), -1.0);
                return finish(&shared);
            }
            Ok(Some(rel)) => rel,
        };
        if !selfupdate::installed() {
            tell(
                &shared,
                4,
                tf("Version {} is available", &[&rel.version]),
                t("This copy was not installed with the setup, so it cannot update itself."),
                -1.0,
            );
            return finish(&shared);
        }
        let heading = tf("Downloading version {}…", &[&rel.version]);
        let ver_info = format!("{} → {}", selfupdate::current(), rel.version);
        let init_detail = if rel.size > 0 {
            format!("{ver_info}  •  {}", size_text(rel.size))
        } else {
            ver_info.clone()
        };
        tell(&shared, 2, heading.clone(), init_detail, -1.0);
        let (s2, h2, vi) = (shared.clone(), heading.clone(), ver_info);
        let progress = move |done: u64, total: Option<u64>| {
            let (detail, p) = match total {
                Some(t) if t > 0 => {
                    let pct = ((done as f64 / t as f64) * 100.0).round() as u32;
                    (format!("{vi}  •  {} / {} ({pct}%)", size_text(done), size_text(t)), done as f32 / t as f32)
                }
                _ => (format!("{vi}  •  {}", size_text(done)), -1.0),
            };
            tell(&s2, 2, h2.clone(), detail, p);
        };
        match selfupdate::download_with_progress(&client, &rel, &update_dir(), &progress).await {
            Ok(setup) => {
                tell(
                    &shared,
                    3,
                    tf("Installing version {}…", &[&rel.version]),
                    t("MediaLab Downloader closes now and opens again when it is installed."),
                    -1.0,
                );
                // a moment to read it, then the setup runs in front of the user
                tokio::time::sleep(Duration::from_millis(1200)).await;
                shared.lock_ok().install = Some((setup, rel.sha256.clone()));
                finish(&shared);
            }
            Err(e) => {
                tell(&shared, 4, t("Could not get the update"), format!("{e:#}"), -1.0);
                finish(&shared);
            }
        }
    });
}
