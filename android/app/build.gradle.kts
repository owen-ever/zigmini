import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// release-signing begin
// Release signing comes only from these variables (passwords are read from files). Without all four, a release task fails; it never falls back to the debug key.
val signingEnvNames = listOf(
    "ZIGMINI_ANDROID_KEYSTORE",
    "ZIGMINI_ANDROID_KEY_ALIAS",
    "ZIGMINI_ANDROID_STORE_PASSWORD_FILE",
    "ZIGMINI_ANDROID_KEY_PASSWORD_FILE",
)
val signingEnv = signingEnvNames.associateWith { System.getenv(it).orEmpty() }
val signingMissing = signingEnv.filterValues { it.isEmpty() }.keys

gradle.taskGraph.whenReady {
    val releaseTask = allTasks.any { it.project == project && Regex("^(assemble|bundle|package|sign)Release$").containsMatchIn(it.name) }
    if (releaseTask && signingMissing.isNotEmpty()) {
        throw GradleException("Release signing is not configured; set ${signingMissing.joinToString(", ")}")
    }
}
// release-signing end

android {
    namespace = "dev.zigmini.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "dev.zigmini.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 72
        versionName = "4.3.0-beta"
    }

    signingConfigs {
        create("release") {
            if (signingMissing.isEmpty()) {
                storeFile = file(signingEnv.getValue("ZIGMINI_ANDROID_KEYSTORE"))
                keyAlias = signingEnv.getValue("ZIGMINI_ANDROID_KEY_ALIAS")
                storePassword = File(signingEnv.getValue("ZIGMINI_ANDROID_STORE_PASSWORD_FILE")).readText().trim()
                keyPassword = File(signingEnv.getValue("ZIGMINI_ANDROID_KEY_PASSWORD_FILE")).readText().trim()
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    // Android maps a font that lies uncompressed in the app file. A compressed one it unpacks into the app's own memory, and Pretendard is 6.7 MB.
    androidResources { noCompress += "ttf" }
    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
            all {
                it.maxHeapSize = "1g"
                // One process for every test class only grows; from an empty build folder it passed the container's memory limit (build.sh).
                it.forkEvery = 65
                it.systemProperty("robolectric.graphicsMode", "NATIVE")
                // Mutation runs are local only (./android/build.sh mutation), never part of the regular test run or CI.
                if (project.hasProperty("zgwMutation")) it.filter.includeTestsMatching("*MutationTest") else it.exclude("**/*MutationTest*")
            }
        }
    }

    packaging {
        resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(project(":core"))

    val composeBom = platform("androidx.compose:compose-bom:2025.12.01")
    implementation(composeBom)
    testImplementation(composeBom)

    implementation("androidx.activity:activity-compose:1.12.4")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.9.4")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.4")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    // QR enrollment (improvement 89): Apache-2.0, needs no Google Play services.
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.16.1")
    testImplementation("org.ow2.asm:asm-tree:9.8") // the in-house layout mutator (WorkStatusLayoutGuardTest); Robolectric already uses ASM 9.8
    testImplementation("androidx.compose.ui:ui-test-junit4")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
