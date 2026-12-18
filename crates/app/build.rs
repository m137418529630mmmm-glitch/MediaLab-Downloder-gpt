fn main() {
    generate_extension_files();
    // "fluent" follows the light/dark switch the app makes at runtime
    // Arabic texts: lang/ar/LC_MESSAGES/swiftget.po (made by lang/make_po.py)
    let config = slint_build::CompilerConfiguration::new()
        .with_style("fluent".into())
        .with_bundled_translations("lang")
        .with_default_translation_context(slint_build::DefaultTranslationContext::None);
    for lang in ["ar", "fr", "es", "de", "pt", "tr", "ru"] {
        println!("cargo:rerun-if-changed=lang/{lang}/LC_MESSAGES/swiftget.po");
    }
    println!("cargo:rerun-if-changed=lang/rs");
    slint_build::compile_with_config("ui/app.slint", config).expect("Slint UI failed to compile");

    // Icon, full version information and a standard manifest for
    // MediaLabDownloader.exe. Antivirus programs trust a program more when it says
    // clearly who made it, what it is and that it runs without admin rights.
    #[cfg(windows)]
    {
        let version = env!("CARGO_PKG_VERSION");
        let mut res = winresource::WindowsResource::new();
        res.set_icon("medialab-downloader.ico");
        res.set("ProductName", "MediaLab Downloader");
        res.set("FileDescription", "MediaLab Downloader");
        res.set("CompanyName", "MediaLab");
        res.set("LegalCopyright", "Copyright (C) 2026 MediaLab");
        res.set("OriginalFilename", "MediaLabDownloader.exe");
        res.set("InternalName", "MediaLabDownloader");
        res.set("ProductVersion", version);
        res.set("FileVersion", version);
        res.set_manifest(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
  <assemblyIdentity type="win32" name="MediaLab.MediaLabDownloader" version="1.0.0.0" processorArchitecture="*"/>
  <description>MediaLab Downloader - download manager</description>
  <trustInfo xmlns="urn:schemas-microsoft-com:asm.v3">
    <security>
      <requestedPrivileges>
        <requestedExecutionLevel level="asInvoker" uiAccess="false"/>
      </requestedPrivileges>
    </security>
  </trustInfo>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
    </application>
  </compatibility>
  <dependency>
    <dependentAssembly>
      <assemblyIdentity type="win32" name="Microsoft.Windows.Common-Controls" version="6.0.0.0" processorArchitecture="*" publicKeyToken="6595b64144ccf1df" language="*"/>
    </dependentAssembly>
  </dependency>
</assembly>
"#,
        );
        if let Err(e) = res.compile() {
            println!("cargo:warning=could not embed the Windows icon: {e}");
        }
    }
}


fn generate_extension_files() {
    use std::fs;
    use std::path::{Path, PathBuf};

    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let ext_root = manifest_dir.join("../../extension");
    println!("cargo:rerun-if-changed={}", ext_root.display());

    fn collect(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for entry in rd.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') {
                continue;
            }
            let rel = path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/");
            if path.is_dir() {
                if rel == "test" {
                    continue;
                }
                println!("cargo:rerun-if-changed={}", path.display());
                collect(root, &path, out);
            } else if path.is_file() {
                if rel == "manifest.json" || rel == "manifest.firefox.json" {
                    continue;
                }
                println!("cargo:rerun-if-changed={}", path.display());
                out.push((rel, path));
            }
        }
    }

    let mut files = Vec::new();
    collect(&ext_root, &ext_root, &mut files);
    files.sort_by(|a, b| a.0.cmp(&b.0));

    let out_dir = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let mut code = String::from("const EXTENSION_FILES: &[(&str, &[u8])] = &[\n");
    for (rel, full) in files {
        let abs = full.canonicalize().unwrap_or(full);
        let raw = abs.to_string_lossy();
        let clean = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
        let abs_str = clean.replace('\\', "/");
        code.push_str(&format!("    ({:?}, include_bytes!({:?})),\n", rel, abs_str));
    }
    code.push_str("];\n");
    fs::write(out_dir.join("extension_files.rs"), code).expect("write extension_files.rs");
}
