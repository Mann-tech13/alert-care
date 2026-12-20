# CareCircle Android handover

CareCircle Android packages the existing React app with Capacitor. The development application ID is `com.carecircle.dev`, version name `1.0`, version code `1`. Confirm a separate production identifier and signing plan before release.

## Windows prerequisites

| Component                                | Selected version                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| Node and npm                             | Node 24 and npm 11                                                              |
| Capacitor core, Android and CLI          | 7.6.11                                                                          |
| Java                                     | JDK 21                                                                          |
| Android Gradle Plugin and Gradle wrapper | 8.7.2 and 8.11.1                                                                |
| Android SDK                              | Minimum API 26. Compile and target API 35.                                      |
| Native HTTP                              | OkHttp 4.12.0                                                                   |
| Firebase Android SDK                     | Firebase BoM 34.0.0, Firebase Messaging and Google services Gradle plugin 4.4.2 |

Install platform SDK 35, platform-tools and Build-Tools 34.0.0 or let Gradle resolve the required Build-Tools. Use Android Studio Ladybug or later with a current Android System WebView or Chrome on the device. API 26 is the configured floor for notification channels. It does not establish runtime support for every Android release or bundled WebView version. [Capacitor 7 Android requirements](https://capacitorjs.com/docs/v8/updating/7-0) · [Capacitor target SDK matrix](https://capacitorjs.com/docs/v8/android/setting-target-sdk) · [Firebase Android setup](https://firebase.google.com/docs/android/setup)

```powershell
$env:JAVA_HOME = 'C:\path\to\jdk-21'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"

npm run android:sync -w @carecircle/frontend
npm run android:open -w @carecircle/frontend
npm run android:debug -w @carecircle/frontend

Push-Location apps/frontend/android
.\gradlew.bat :app:testDebugUnitTest
.\gradlew.bat :app:connectedDebugAndroidTest
.\gradlew.bat :app:lintDebug
Pop-Location
```

`android:sync` builds the app with Vite’s Android mode into `apps/frontend/dist-android`, then copies bundled assets into the native project. The normal WEB build still outputs `apps/frontend/dist`. The debug APK path is `apps/frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Check its size with `Get-Item`. Keep build outputs, APKs, local SDK paths and signing material outside version control.

Run asset sync before starting Gradle. Asset sync recreates the generated Cordova plugin module and its lint intermediates. The project's Gradle configuration aligns that module's standalone instrumentation runtime to Capacitor's Kotlin BOM. See the [acceptance report](FINAL_ACCEPTANCE.md) for the unscoped connected test result.

## Local API and device

The emulator debug build connects to `http://10.0.2.2:3000/api/v1`. Bind the local backend API to the host loopback. Use isolated data and an in-memory email override for connected verification.

For a physical device with USB debugging enabled, rebuild with the alternate debug host and use ADB reverse.

```powershell
$adb = "$env:ANDROID_HOME\platform-tools\adb.exe"
& $adb devices -l
& $adb reverse tcp:3000 tcp:3000

Push-Location apps/frontend/android
.\gradlew.bat assembleDebug -PcarecircleDebugHost=127.0.0.1
& $adb install -r app/build/outputs/apk/debug/app-debug.apk
& $adb shell am start -n com.carecircle.dev/.MainActivity
Pop-Location
```

Select an explicit ADB serial when multiple devices are attached. To inspect native crashes, use the IDE’s local Logcat crash buffer and redact device or account data before sharing excerpts. Never share WebView requests, credentials or Firebase registration tokens. Configure an explicit `-PcarecircleReleaseOrigin=https://<approved-api-host>` for release builds. The application fails closed when the release API origin is missing. PostgreSQL remains on the server.

## Native authentication and storage

The platform bridge sends requests only to the build-configured API origin and `/api/v1` paths. OkHttp avoids cookies, disables redirects and automatic connection retry, and uses default TLS verification. Android sends `X-CareCircle-Transport: android` and uses a bearer credential for protected requests. Anonymous OTP and refresh requests carry no access credential. The frontend retains the existing WEB cookie and CSRF path in the WEB build. Native responses are fenced when the caller cancels or the account changes.

OTP persists an atomic AES-GCM encrypted session record backed by Android Keystore before loading `/me`. Android backups and device transfers exclude the protected preferences and installation identity. Key invalidation or invalid ciphertext requires fresh authentication. Hardware backing was not established. A rooted or otherwise compromised device and malicious code executing in the trusted app process remain outside this protection model.

Refresh uses one in-flight operation per session. It persists a marker before sending the refresh token, then commits both replacement credentials before releasing dependent requests. The original absolute expiry is preserved. A confirmed rate limit uses Retry-After. A timeout, interrupted refresh marker or failed replacement persistence requires fresh authentication. The application never automatically retries a refresh or replays an ambiguous medication or dose mutation. Authenticated reads may recover once after an access-token denial.

Confirmed logout revokes the backend session and clears local credentials, notification navigation and private caches. The explicit local-only sign-out option removes local credentials when a server response is unavailable. A still-active remote session may need revocation from another authenticated session. Registration remains unavailable when the server denies the existing installation association.

## Firebase and permissions

Use a separately authorized Firebase test project matching `com.carecircle.dev`. Obtain its client `google-services.json` and place it in `apps/frontend/android/app/`. The file is ignored. Without it, the build can run with push unavailable. Configure the matching backend Firebase HTTP v1 project and service account using the existing backend configuration. Keep server keys outside Gradle, React and the APK. Do not send live test notifications until explicitly authorized. [Google services configuration](https://firebase.google.com/docs/android/google-services-plugin-and-file)

The app uses a random installation ID stored in a private, non-restored preference. After authenticated startup, it checks system permission and reconciles the authenticated installation with the backend. On Android 13 and later, ask from Android notification settings when the user chooses **Allow notifications**. When Android requires Settings, use **Open system notification settings**. Foreground entry rechecks permission, membership, consent and registration. A locally or remotely deactivated installation stays inactive until the user explicitly enables it.

The app creates the server’s four sound and vibration channels. Android system channel settings take precedence over account preferences. Channels are never recreated to override user choices. Firebase handles background display for the existing notification payload. Foreground reception presents generic text using the corresponding channel. Taps supply only an opaque alert ID. The app checks the current account’s feed and current dose permission before navigation. Old or unresolved IDs fall back to owned notifications. Android can suppress delivery while an app is force-stopped, offline, disallowed by device settings or lacks Google Play services. Provider acceptance and in-app read do not establish on-device display.

The APK loads bundled application assets. The WebView disallows file and mixed-content access, applies a bundled-content policy, and sends external HTTPS links to the system browser. Debug cleartext is restricted to the emulator host and ADB reverse address. There is no durable offline queue. A pending dose response can be lost if the app process is terminated.

See the [verification record](design/verification/6.6/README.md) for native and WEB results and remaining release gates.
