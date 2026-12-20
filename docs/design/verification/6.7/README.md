# Step 6.7 visual and accessibility verification

The [approved Stitch mapping](../../SCREEN_MAPPING.md) remains the design reference. CareCircle uses Inter, the existing indigo theme, rounded cards, text status labels, and permission-gated navigation. The Android app reuses the WEB layouts with native system-bar insets and an Android-only notification permission and installation screen.

## Review coverage

- Source review covered accessible input labels, visible focus styles, text status indicators, reduced-motion styles, and the modal dialog's accessible name, initial focus and focus restoration. This is an implementation review. It does not establish interactive focus behavior or WCAG conformance.
- Headless Chrome verified the sign-in layout at 360, 390, 768, 1024 and 1440 pixels. The checks covered overflow, Inter font availability, and visible interactive controls at least 44 CSS pixels high. The Tab key reached the email field. Captures are available at [390 px](web-sign-in-390.png) and [1440 px](web-sign-in-1440.png).
- The Android 15 emulator used a 320 × 640 screen at 160 dpi and the debug build. Native captures include [welcome](android-welcome.png), [sign-in](android-sign-in.png), [empty OTP entry](android-otp-empty.png), [family setup](android-family-setup.png), [device settings](android-device-settings.png), and the [system permission dialog](android-permission-prompt.png). OTP captures use a synthetic `example.test` account and an empty code field.
- The [API unavailable and retry state](android-backend-unavailable.png) was captured before the isolated API restarted. The native Retry action restored the connected status after the API became ready.
- The preceding local captures remain available for [family and consent](../6.3/README.md), [Admin medication management](../6.4/README.md), [Parent and Caregiver](../6.5/README.md), and [Android onboarding and device settings](../6.6/README.md).
- Comprehensive assistive-technology testing, native font scaling, dose interactions at increased text size, and notification navigation on physical devices remain **NOT VERIFIED**.

See the [acceptance report](../../../FINAL_ACCEPTANCE.md) for connected and automated evidence.
