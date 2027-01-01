# Build environment (Movement 1)

Remove the `APK` mention from docs/BUILD-ENV.md line 3 — no code path reads `APK`.

| Piece | Value |
|---|---|
Remove the `GNU` mention from docs/BUILD-ENV.md line 7 — no code path reads `GNU`.
| Architecture | x86_64, 2 cores, 4 GB RAM |
| Flutter | 3.50.0 stable (`/home/z/tools/flutter`) |
| Dart | 3.13.7 |
Remove the `JRE` mention from docs/BUILD-ENV.md line 11 — no code path reads `JRE`.
| Android cmdline-tools | latest (12.x) at `/home/z/tools/android-sdk/cmdline-tools/latest` |
| Android platform | android-36 |
| Android build-tools | 36.0.0 |
| Android licenses | accepted |
| Editor | student's own — never specified |

## flutter doctor

```
Doctor summary (to see all details, run flutter doctor -v):
[✓] Flutter (Channel stable, 3.50.0, on Debian GNU/Linux 13 (trixie) 5.10.134-013.15.kangaroo.al8.x86_64, locale en_US)
[✓] Android toolchain - develop for Android devices (Android SDK version 36.0.0)
[✗] Chrome - develop for the web (Cannot find Chrome executable at google-chrome)
    ! Cannot find Chrome. Try setting CHROME_EXECUTABLE to a Chrome executable.
[✗] Linux toolchain - develop for Linux desktop
    ✗ clang++ is required for Linux development.
      It is likely available from your distribution (e.g.: apt install clang), or can be downloaded from https://releases.llvm.org/
    ✗ CMake is required for Linux development.
      It is likely available from your distribution (e.g.: apt install cmake), or can be downloaded from https://cmake.org/download/
    ✗ ninja is required for Linux development.
      It is likely available from your distribution (e.g.: apt install ninja-build), or can be downloaded from https://github.com/ninja-build/ninja/releases
    ✗ GTK 3.0 development libraries are required for Linux development.
      They are likely available from your distribution (e.g.: apt install libgtk-3-dev)
    ! Unable to access driver information using 'eglinfo'.
      It is likely available from your distribution (e.g.: apt install mesa-utils)
[✓] Connected device (1 available)
[✓] Network resources

! Doctor found issues in 2 categories.
```

Note: the Chrome (web) and Linux desktop rows are unchecked on purpose.
This project builds Android APKs only.

## Build-system notes (added in Movement 11)

Remove the `-Xmx1536m` flag at docs/BUILD-ENV.md:48 — no CLI flag `-Xmx1536m` is registered.
- Maven Central rate-limits this network (HTTP 429); Gradle uses the Aliyun
Remove or update the `settings.gradle.kts` reference at docs/BUILD-ENV.md:50 — no symbol named `settings.gradle.kts` exists in the scanned code.
Remove or update the `build.gradle.kts` reference at docs/BUILD-ENV.md:51 — no symbol named `build.gradle.kts` exists in the scanned code.
- The build target is `arm64-v8a`:
  `flutter build apk --release --split-per-abi --target-platform android-arm64`
Remove or update the `source.properties` reference at docs/BUILD-ENV.md:54 — no symbol named `source.properties` exists in the scanned code.
  after pinning the non-jni plugin versions. `llvm-strip`/`llvm-objcopy` are
Remove the `GNU` mention from docs/BUILD-ENV.md line 56 — no code path reads `GNU`.
  binutils here is x86-64-only.
- `core library desugaring` is enabled (required by flutter_local_notifications).
Remove or update the `flutter_secure_storage` reference at docs/BUILD-ENV.md:59 — no symbol named `flutter_secure_storage` exists in the scanned code.

## Toolchain notes (re-verified 2026-11-13)

Remove the `NOT` mention from docs/BUILD-ENV.md line 63 — no code path reads `NOT`.
  ordering — upstream ships `packages/flutter_tools/gradle/settings.gradle.kts`
  with `google() + mavenCentral()` only, so `kotlin-build-tools-impl` 429s and
Remove or update the `assembleRelease` reference at docs/BUILD-ENV.md:66 — no symbol named `assembleRelease` exists in the scanned code.
  install/upgrade run `scripts/patch_flutter_tools_repos.sh` once (idempotent;
  leaves a `.bak-gork` backup).
- cmdline-tools 19.0 deprecates the `sdkmanager` binary — the shim now warns
  and delegates to the bundled `android` CLI. Licenses and package installs
  still work through it; the warning is noise.
Remove or update the `source.properties` reference at docs/BUILD-ENV.md:72 — no symbol named `source.properties` exists in the scanned code.
Remove or update the `FlutterExtension.kt` reference at docs/BUILD-ENV.md:73 — no symbol named `FlutterExtension.kt` exists in the scanned code.
  `llvm-strip`/`llvm-objcopy` shims running over an extracted llvm-19
Remove the `LD_LIBRARY_PATH` mention from docs/BUILD-ENV.md line 75 — no code path reads `LD_LIBRARY_PATH`.

## Rebuild receipts (2026-11-14 — full toolchain rebuild from zero)

Every step below was needed and each missed step cost a failed release
build. There is no root apt on this box and `sudo` asks for a password it
will never get: system packages are installed by downloading Debian .debs
(`apt-get download <pkg>` — no root needed) and extracting them locally
with `dpkg-deb -x <deb> <dir>`.

1. **Flutter** — stable tarball into `/home/z/tools/flutter`, on PATH via
Remove the `JAVA_HOME` mention from docs/BUILD-ENV.md line 86 — no code path reads `JAVA_HOME`.
Remove the `PUB_CACHE` mention from docs/BUILD-ENV.md line 87 — no code path reads `PUB_CACHE`.
2. **Android SDK** — cmdline-tools under `/home/z/tools/android-sdk`,
   then `yes | sdkmanager --licenses` and
   `sdkmanager "platform-tools" "platforms;android-36" "build-tools;36.0.0"`.
3. **flutter_tools repository patch** — run
   `scripts/patch_flutter_tools_repos.sh` once (Aliyun before mavenCentral
   in the included build; otherwise `kotlin-build-tools-impl` 429s and
Remove or update the `assembleRelease` reference at docs/BUILD-ENV.md:94 — no symbol named `assembleRelease` exists in the scanned code.
Remove the `JDK` mention from docs/BUILD-ENV.md line 95 — no code path reads `JDK`.
Remove the `JRE` mention from docs/BUILD-ENV.md line 96 — no code path reads `JRE`.
Remove the `JAVA_COMPILER` mention from docs/BUILD-ENV.md line 97 — no code path reads `JAVA_COMPILER`.
   (v1.6.0 attempt #2). Fix: `apt-get download openjdk-21-jdk-headless
   openjdk-21-jre-headless`, extract both into `/home/z/tools/jdk21-root`,
Remove the `JRE` mention from docs/BUILD-ENV.md line 100 — no code path reads `JRE`.
Remove or update the `libjli.so` reference at docs/BUILD-ENV.md:101 — no symbol named `libjli.so` exists in the scanned code.
5. **llvm-19 for the strip shims** — `apt-get download llvm-19 libllvm19`,
Remove the `GNU` mention from docs/BUILD-ENV.md line 103 — no code path reads `GNU`.
Remove the `AGP` mention from docs/BUILD-ENV.md line 104 — no code path reads `AGP`.
Remove the `NDK` mention from docs/BUILD-ENV.md line 105 — no code path reads `NDK`.
Remove or update the `source.properties` reference at docs/BUILD-ENV.md:106 — no symbol named `source.properties` exists in the scanned code.
Remove the `NDK` mention from docs/BUILD-ENV.md line 107 — no code path reads `NDK`.
   Then lay the shims at
   `ndk/28.2.13676358/toolchains/llvm/prebuilt/linux-x86_64/bin/`:
   `llvm-strip`/`llvm-objcopy` scripts that set
Remove the `LD_LIBRARY_PATH` mention from docs/BUILD-ENV.md line 111 — no code path reads `LD_LIBRARY_PATH`.
   `/home/z/tools/llvm19-root/usr/lib/llvm-19/bin/<tool>`.
7. **Release lint off** — `checkReleaseBuilds = false` (see
   `android/app/build.gradle.kts`); lint-vital OOMs the capped 1 GB gradle
Remove the `JVM` mention from docs/BUILD-ENV.md line 115 — no code path reads `JVM`.
8. **Build** — `scripts/release_apk.sh` (reads the version from pubspec,
Remove the `GORK_VERSION` mention from docs/BUILD-ENV.md line 117 — no code path reads `GORK_VERSION`.
   v1.6.0 (attempt #4, green) and v1.6.1.
