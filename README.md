# ROS Voicemail Downloader

Chrome extension that saves voicemail WAV attachments from `no-reply@storiesinthecloud.com` as `Voicemail - 18482221749.wav` using the caller's number in that message.
After updating, open `chrome://extensions`, reload ROS Voicemail Downloader,
and refresh every open Gmail tab before downloading again. Version 1.2.3 uses
session storage to keep pending filenames available if Chrome stops its service
worker. An inactive worker is normal; Chrome wakes it when needed.

Download requests expire after two minutes. If multiple different callers have
pending downloads in the same Gmail account, the extension keeps Gmail's original
filename rather than risk assigning the wrong caller number.

Run checks with `node --test tests/*.test.cjs`.

TorahAnytime Audio Downloader 1.0.5 or newer can stay enabled alongside this
extension. ROS is the only filename listener: it names Gmail voicemails as before
and asks TorahAnytime for the stored filename of downloads TorahAnytime starts.
This avoids Chrome treating even empty responses from two listeners as competing
filenames. Both extensions also work independently. No fixed extension IDs or
installation order are required. Reload both extensions and refresh open Gmail
and TorahAnytime tabs after updating.

The optional coexistence check uses the sibling `../Chrome-TA-Plugin` checkout
when available. It tests alternating lecture/voicemail downloads, persisted
filenames after worker restarts, and the single-listener requirement.

For a real browser regression check, install `playwright-core` and a compatible
Chromium or Chrome for Testing build outside this extension, then run
`node scripts/browser-coexistence.cjs`. Set `PLAYWRIGHT_CORE_PATH` to the module
path and `CHROMIUM_EXECUTABLE_PATH` to the browser executable if needed. This
uses temporary profiles and synthetic attachments, checks actual saved filenames
while alternating extensions in both load orders and testing each alone, and
checks Chrome's extension warnings. It does not access your Gmail account.
