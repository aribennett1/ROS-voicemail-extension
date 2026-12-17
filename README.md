# ROS Voicemail Downloader

Chrome extension that saves voicemail WAV attachments from `no-reply@storiesinthecloud.com` as `Voicemail - 18482221749.wav` using the caller's number in that message.
After updating, open `chrome://extensions`, reload ROS Voicemail Downloader,
and refresh every open Gmail tab before downloading again. Version 1.2.1 uses
session storage to keep pending filenames available if Chrome stops its service
worker. An inactive worker is normal; Chrome wakes it when needed.

Download requests expire after two minutes. If multiple different callers have
pending downloads in the same Gmail account, the extension keeps Gmail's original
filename rather than risk assigning the wrong caller number.

Run checks with `node --test tests/*.test.cjs`.
