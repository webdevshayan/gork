import java.util.Properties

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Issue #51 (2026-12-11 security sweep): the Movement 62 pinned keystore + its
// passwords were PUBLIC in git history and are burned. Signing material now
// comes only from outside the repo, in priority order:
//   1. local UNTRACKED android/key.properties (storeFile/storePassword/keyAlias/keyPassword)
//   2. env vars GORK_KEYSTORE_FILE / GORK_KEYSTORE_PASSWORD / GORK_KEY_ALIAS / GORK_KEY_PASSWORD
// If neither yields an existing keystore file with passwords, release builds
// fall back to DEBUG signing with a loud warning - never red on missing secrets
// (same fail-open contract as voicetype PR #4), but such output must never be
// distributed as the release identity. The checkNoTrackedSigningMaterial task
// fails the build if git ever tracks signing material again.
val keystoreProperties = Properties().apply {
    val f = rootProject.file("key.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

fun signingValue(propKey: String, envName: String): String? =
    keystoreProperties.getProperty(propKey)?.takeIf { it.isNotBlank() }
        ?: System.getenv(envName)?.takeIf { it.isNotBlank() }

val releaseStoreFile = signingValue("storeFile", "GORK_KEYSTORE_FILE")
val releaseStorePassword = signingValue("storePassword", "GORK_KEYSTORE_PASSWORD")
val releaseKeyAlias = signingValue("keyAlias", "GORK_KEY_ALIAS") ?: "gork"
val releaseKeyPassword = signingValue("keyPassword", "GORK_KEY_PASSWORD")

android {
    namespace = "dev.shayan.gork"
    compileSdk = flutter.compileSdkVersion

    // The Flutter plugin forces an NDK download via a synthetic empty CMake
    // build. Nothing in this app compiles native code, so this runs after
    // the plugin's own finalizeDsl and clears that path. The NDK is still
    // needed by AGP's strip step (packaging): the Flutter engine .so ships
    // unstripped upstream and StripNativeLibraries is what slims it into
    // the APK. Keeping debug symbols here instead shipped a 169 MB engine
    // in v1.5.0 — the blanket is gone on purpose.
    androidComponents {
        finalizeDsl { extension ->
            extension.externalNativeBuild.cmake.path = null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        // Required by flutter_local_notifications.
        isCoreLibraryDesugaringEnabled = true
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "dev.shayan.gork"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // flutter_secure_storage requires API 23+.
        minSdk = maxOf(23, flutter.minSdkVersion)
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    buildTypes {
        release {
            val canSignRelease = releaseStoreFile != null &&
                releaseStorePassword != null && releaseKeyPassword != null &&
                file(releaseStoreFile!!).exists()
            if (canSignRelease) {
                // Local untracked keystore (issue #51 contract).
                signingConfig = signingConfigs.create("gorkRelease").apply {
                    storeFile = file(releaseStoreFile!!)
                    storePassword = releaseStorePassword!!
                    keyAlias = releaseKeyAlias
                    keyPassword = releaseKeyPassword!!
                }
            } else {
                // Fail-open (voicetype PR #4 contract): missing/unusable local
                // signing material must never turn the build red.
                println(
                    "WARNING: no usable gork release signing material " +
                    "(tracked keystore removed per issue #51; provide an " +
                    "untracked android/key.properties or GORK_KEYSTORE_* env). " +
                    "Falling back to DEBUG signing - do NOT distribute this as " +
                    "the release identity.")
                signingConfig = signingConfigs.getByName("debug")
            }
        }
    }

    lint {
        // The 4 GB build box OOMs lint-vital in metaspace while analyzing
        // plugin Kotlin (image_picker_android) — it killed the v1.6.0 build
        // after the whole compile had succeeded. The gradle JVM is capped
        // at 1 GB (see gradle.properties); lint-vital needs more than that.
        // The app's quality gates are the flutter test suite and the
        // release size gate (scripts/check_release_apk.sh), not lint.
        checkReleaseBuilds = false
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// Issue #51 remediation 5 - tracked-signing-material guard: the build fails
// if git ever tracks keystore/key.properties again. Outside a git work tree
// (tarball builds) `git ls-files` fails -> treated as pass.
val checkNoTrackedSigningMaterial = tasks.register("checkNoTrackedSigningMaterial") {
    doLast {
        val proc = ProcessBuilder(
            "git", "ls-files", "--", "key.properties", "app/gork-release.keystore",
            "*.keystore", "*.jks")
            .directory(rootProject.projectDir)
            .start()
        val tracked = proc.inputStream.bufferedReader().readText().trim()
        val failed = proc.waitFor() != 0
        if (!failed && tracked.isNotEmpty()) {
            throw GradleException(
                "Signing material tracked in git (issue #51): $tracked - untrack it.")
        }
    }
}
tasks.whenTaskAdded {
    if (name.startsWith("assemble") || name.startsWith("bundle")) {
        if (name.contains("Release")) {
            dependsOn(checkNoTrackedSigningMaterial)
        }
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.5")
}
