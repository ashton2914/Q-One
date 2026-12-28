import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const TAURI_DIR = path.resolve(process.cwd(), "src-tauri");
const TAURI_CONF_PATH = path.join(TAURI_DIR, "tauri.conf.json");

describe("Windows per-user installer configuration", () => {
  const tauriConf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, "utf8"));

  it("declares .qone file association in tauri.conf.json", () => {
    const associations = tauriConf.bundle?.fileAssociations ?? [];
    const qoneAssoc = associations.find(
      (entry) => Array.isArray(entry.ext) && entry.ext.includes("qone"),
    );

    expect(qoneAssoc).toBeDefined();
    expect(qoneAssoc.name).toBeTruthy();
    expect(qoneAssoc.name).not.toMatch(/\s/);
    expect(qoneAssoc.description).toBeTruthy();
  });

  it("configures NSIS installer for currentUser under AppData\\Local\\Programs\\Q-One", () => {
    const nsis = tauriConf.bundle?.windows?.nsis;
    expect(nsis?.installMode).toBe("currentUser");
    expect(nsis?.template).toBe("./windows/installer.nsi");

    const templatePath = path.resolve(TAURI_DIR, nsis.template);
    expect(fs.existsSync(templatePath)).toBe(true);

    const nsi = fs.readFileSync(templatePath, "utf8");
    expect(nsi).toContain('StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\${PRODUCTNAME}"');
    expect(nsi).not.toContain('StrCpy $INSTDIR "$LOCALAPPDATA\\${PRODUCTNAME}"');
    expect(nsi).toContain("RequestExecutionLevel user");
    expect(nsi).toContain("!insertmacro APP_ASSOCIATE");
    expect(nsi).toContain("!insertmacro APP_UNASSOCIATE");
  });

  it("configures WiX MSI installer for perUser under LocalAppDataFolder\\Programs with HKCU .qone associations", () => {
    const wix = tauriConf.bundle?.windows?.wix;
    expect(wix?.template).toBe("./windows/main.wxs");

    const templatePath = path.resolve(TAURI_DIR, wix.template);
    expect(fs.existsSync(templatePath)).toBe(true);

    const wxs = fs.readFileSync(templatePath, "utf8");

    // Per-user scope & directory hierarchy
    expect(wxs).toContain('InstallScope="perUser"');
    expect(wxs).not.toContain('InstallScope="perMachine"');
    expect(wxs).toContain('<Directory Id="LocalAppDataFolder">');
    expect(wxs).toContain('<Directory Id="LocalAppDataProgramsFolder" Name="Programs">');
    expect(wxs).toContain('<Directory Id="INSTALLDIR" Name="{{product_name}}"/>');
    expect(wxs).not.toContain('<Directory Id="$(var.PlatformProgramFilesFolder)"');

    // HKCU file association registration (no advertised HKCR/HKLM entries)
    expect(wxs).toContain('<RegistryKey Root="HKCU" Key="Software\\Classes\\.{{ext}}">');
    expect(wxs).toContain(
      '<RegistryKey Root="HKCU" Key="Software\\Classes\\\\{{../../product_name}}.{{ext}}">',
    );
    expect(wxs).not.toContain('Advertise="yes"');
    expect(wxs).not.toContain('<RegistryKey Root="HKLM"');

    // WiX ICE38 (HKCU registry KeyPath for user-profile Path component) & ICE64 (RemoveFolder)
    expect(wxs).toContain(
      '<File Id="Path" Source="{{main_binary_path}}" Checksum="yes"/>',
    );
    expect(wxs).toContain('Name="Installed" Type="integer" Value="1" KeyPath="yes"');
    expect(wxs).toContain('Directory="LocalAppDataProgramsFolder"');

    // Guard against accidental Handlebars backslash escaping (`\{{` instead of `\\{{`)
    expect(wxs).not.toMatch(/[^\\]\\\{\{/);

    // Windows Add/Remove Programs metadata & in-place upgrade/maintenance support
    expect(wxs).toContain('<Property Id="ARPPRODUCTICON" Value="ProductIcon" />');
    expect(wxs).toContain('<SetProperty Id="ARPINSTALLLOCATION" Value="[INSTALLDIR]"');
    expect(wxs).toContain('<UIRef Id="WixUI_InstallDir" />');
    expect(wxs).toContain('<MajorUpgrade ');

    // Uninstall never removes user ~/.config settings
    expect(wxs).not.toContain(".config");

    // Avoid MsiShortcutProperty (System.AppUserModel.ID) which triggers non-fatal
    // Windows Installer Warning 1946 on per-user Start Menu shortcuts (#17)
    expect(wxs).not.toContain("<ShortcutProperty");
    expect(wxs).not.toContain("System.AppUserModel.ID");
  });

  it("supports uninstall/update when already installed, registers in Windows Apps list, and preserves .config settings", () => {
    const nsiPath = path.resolve(TAURI_DIR, "./windows/installer.nsi");
    const nsi = fs.readFileSync(nsiPath, "utf8");

    // Registers in Windows Apps & Features / Programs and Features (Uninstall registry key)
    expect(nsi).toContain('WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName"');
    expect(nsi).toContain('WriteRegStr SHCTX "${UNINSTKEY}" "UninstallString"');

    // Detects both per-user (HKCU) and legacy per-machine (HKLM) WiX installs
    expect(nsi).toContain('EnumRegKey $1 HKCU "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"');
    expect(nsi).toContain('EnumRegKey $1 HKLM "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall"');

    // Maintenance page exits cleanly after Uninstall-only selection instead of reinstalling
    expect(nsi).toContain("Var UninstallOnlyMode");
    expect(nsi).toContain("StrCpy $UninstallOnlyMode 1");
    expect(nsi).toContain("${If} $UninstallOnlyMode = 1");

    // Migrating from legacy WiX MSI during update/upgrade runs msiexec passively/quietly
    // so Windows Installer does not show an interactive "Are you sure you want to uninstall?" prompt
    expect(nsi).toContain('StrCpy $R1 "$R1 /passive /norestart"');
    expect(nsi).toContain('StrCpy $R1 "$R1 /qn /norestart"');

    // Uninstall never deletes user settings under ~/.config
    expect(nsi).not.toContain(".config");
  });

  it("bundles TERMS-AND-LICENSE.txt with MIT license and copyright in tauri.conf.json", () => {
    const bundle = tauriConf.bundle;
    expect(bundle?.license).toBe("MIT");
    expect(bundle?.copyright).toBe("Copyright (c) 2026 Ashton (Q-One)");
    expect(bundle?.licenseFile).toBe("../TERMS-AND-LICENSE.txt");
    expect(bundle?.resources).toMatchObject({
      "../TERMS-AND-LICENSE.txt": "TERMS-AND-LICENSE.txt",
      "resources/cad-engine/**/*": "cad-engine/",
    });

    const termsPath = path.resolve(TAURI_DIR, bundle.licenseFile);
    expect(fs.existsSync(termsPath)).toBe(true);

    const terms = fs.readFileSync(termsPath, "utf8");
    expect(terms).toContain("Q-One Desktop");
    expect(terms).toContain("MIT License");
    expect(terms).toContain("Copyright (c) 2026 Ashton (Q-One)");
    expect(terms).toContain('provided "AS IS"');
    expect(terms).toContain("Local Data Processing and Network Access");
    expect(terms).toContain("Third-Party Open-Source Software");
  });

  it("displays terms in NSIS and WiX installers without requiring a checkbox", () => {
    const nsiPath = path.resolve(TAURI_DIR, "./windows/installer.nsi");
    const nsi = fs.readFileSync(nsiPath, "utf8");
    expect(nsi).toContain('!insertmacro MUI_PAGE_LICENSE "${LICENSE}"');
    expect(nsi).toContain("!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfPassive");
    expect(nsi).not.toContain("MUI_LICENSEPAGE_CHECKBOX");
    expect(nsi).not.toContain("MUI_LICENSEPAGE_RADIOBUTTONS");

    const wxsPath = path.resolve(TAURI_DIR, "./windows/main.wxs");
    const wxs = fs.readFileSync(wxsPath, "utf8");
    expect(wxs).toContain('<Dialog Id="QOneLicenseDlg"');
    expect(wxs).toContain('<Text SourceFile="!(wix.WixUILicenseRtf)" />');
    expect(wxs).toContain('Value="QOneLicenseDlg"');
    expect(wxs).toContain('Text="I &amp;Agree"');
    expect(wxs).not.toContain('Type="CheckBox"');
    expect(wxs).not.toContain("LicenseAccepted");
  });

  it("bundles terms in WiX with an HKCU RegistryValue KeyPath instead of {{resources}} to satisfy ICE38", () => {
    const wxsPath = path.resolve(TAURI_DIR, "./windows/main.wxs");
    const wxs = fs.readFileSync(wxsPath, "utf8");

    expect(wxs).not.toContain("{{resources}}");
    expect(wxs).not.toContain("resource_file_ids");
    expect(wxs).toContain(
      '<Component Id="TermsAndLicense" Guid="7E6A9B2D-4C1F-4E8A-9B3D-2F6A8C1E5D40" Win64="$(var.Win64)">',
    );
    expect(wxs).not.toContain('<Component Id="TermsAndLicense" Guid="*"');
    expect(wxs).toContain(
      '<File Id="TermsAndLicense" Source="{{license}}" Name="TERMS-AND-LICENSE.rtf" />',
    );
    expect(wxs).toContain('Name="TermsAndLicense" Type="integer" Value="1" KeyPath="yes"');
    expect(wxs).toContain('<ComponentRef Id="TermsAndLicense"/>');
  });
});
