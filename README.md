# TTD Autofill - Chrome Extension

A lightweight Chrome extension designed to simplify entering pilgrim details on the Tirumala Tirupati Devasthanams (TTD) online darshan booking portal.

## Overview

TTD Autofill helps users enter pilgrim information into the booking form without repeatedly typing the same details.

The extension provides a simple popup interface where users can enter pilgrim details and trigger autofill on the supported booking page.

## Features

- Autofill pilgrim names and ages.
- Support multiple pilgrim entries.
- Handle gender and photo ID proof dropdown selections.
- Automatically enter photo ID numbers when the relevant field becomes available.
- Simple and user-friendly popup interface.
- Built using Chrome Extension Manifest V3.

## Tech Stack

- HTML5
- CSS3
- JavaScript
- Chrome Extension APIs
- DOM Manipulation

## Project Structure

```text
TTD-Autofill/
├── manifest.json
├── popup.html
├── popup.js
├── content.js
├── background.js
└── README.md
```

## Installation

1. Clone or download this repository.
2. Extract the project folder if downloaded as a ZIP.
3. Open Google Chrome.
4. Navigate to `chrome://extensions`.
5. Enable Developer Mode.
6. Click **Load unpacked**.
7. Select the TTD-Autofill project folder.
8. Open the supported TTD booking page and use the extension.

## Usage

1. Open the extension from the Chrome toolbar.
2. Enter pilgrim details in the provided format.
3. Navigate to the supported pilgrim details section.
4. Click the autofill button.
5. Verify all entered details before proceeding.

## Important Notes

- This extension is intended to assist with entering pilgrim details only.
- Users must verify all information before proceeding.
- OTP verification, CAPTCHA, booking confirmation and payment must be completed manually.
- The extension does not guarantee ticket availability or booking confirmation.
- Keep personal identification information private.

## Future Improvements

- Save and manage multiple pilgrim profiles.
- Improve compatibility with dynamic form elements.
- Add validation for user-entered details.
- Improve error handling and user feedback.

## Disclaimer

This is an independent educational project and is not affiliated with or endorsed by TTD. Use it responsibly and in accordance with the portal's terms and policies.

## Author

Developed as a personal project to explore Chrome Extension development, JavaScript, DOM manipulation and browser automation.
