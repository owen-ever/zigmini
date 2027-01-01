English | [한국어](phone-app.ko.md)

# The app on your Android phone

This guide shows every window you see when you put the app on your phone and connect it. You don't have to be a developer. If the program isn't on your computer yet, start with the [Windows guide](setup-windows.md) or the [Mac guide](setup.md).

The app isn't in the Play Store. That's why your phone asks more questions than usual. Each one is explained below.

## Before you start

- An Android phone with Android 8 or newer.
- The phone needs the internet for the download.
- On the computer, choose how the phone connects: [on Windows](setup-windows.md#phone) or [on a Mac](setup.md#external-access). With **Home Wi-Fi only**, the phone has to be on the same Wi-Fi as the computer.

You will use two QR codes. The first one downloads the app, and you scan it with the phone's own camera. The second one connects the app, and you scan it inside the app.

The pictures are drawings. Words in brackets, like (Allow only this time), say what a button does, because we haven't confirmed its English name.

## Install the app

### 1. Scan the first QR code

On the computer, open **Settings** on the web page, find **Download the app** and press **Create**. Open the camera on your phone, point it at the QR code and press the link that appears.

If your browser opens for the first time, it may ask about an account or its own notifications. You can go on without either.

### 2. Allow the download

**Why:** the browser asks this about app files that don't come from the Play Store.

**Press:** **Download anyway**.

![The question before the download. Download anyway is marked as the one to press.](images/phone-app-download.en.svg)

### 3. Open the downloaded file

**Why:** the download only saves the file. You have to open it yourself.

**Press:** the word that opens the file, in the line that says the download is finished. This line goes away after a few seconds. If you missed it, press the three dots at the top right of the browser, then the entry for downloads, then `zigmini.apk`.

### 4. Allow the installation

**Why:** Android asks once whether your browser may install apps.

**Press:** the button that allows it only this time. That's enough, and going by its name you don't have to undo anything later.

![The question whether the browser may install apps. The button for this one time is marked.](images/phone-app-allow.en.svg)

Other phones show this as a switch in the settings. Press **Settings** in the window, turn on **Allow from this source** and go back. Afterwards, [turn the switch off again](#turn-the-switch-off-again).

### 5. Start the installation

**Why:** Android asks whether you want this app. It's called **지그미니** there, which is Zigmini in Korean letters.

**Press:** **Install**.

### 6. Let Google check the app

**Why:** Google Play Protect, the virus protection of your phone, hasn't seen this app before. It wants to send the app to Google for a check.

**Press:** **Scan app**. We recommend this check. The other blue button, **Don't install app**, ends the installation.

![The Play Protect window. Scan app is marked as the button to press. Don't install app ends the installation.](images/phone-app-protect.en.svg)

### 7. Wait for the check

**Why:** Google is looking at the app now.

**Press:** nothing. The button in this window stops the installation. The check took about 20 seconds the one time we measured it. It can take longer on your phone.

### 8. Press the install button once more

**Why:** the check is done, but the app isn't on your phone yet. The window says that the app looks safe.

**Press:** the button that installs the app.

![The result of the check. The button that installs the app is marked, and it has to be pressed once more.](images/phone-app-result.en.svg)

If Google says instead that the app may be harmful, don't install it. Check that you scanned the QR code from your own computer, and tell us in [GitHub Issues](https://github.com/owen-ever/zigmini/issues).

### 9. Open the app

**Why:** the app is on your phone now.

**Press:** **Open**. If you press **Done**, you find the app later under the name **지그미니** among your apps.

![The window after the installation. Open is marked as the button to press.](images/phone-app-done.en.svg)

### 10. Answer the questions of the app

**Why:** the app wants to tell you when an answer or a question is waiting for you.

**Press:** the button that allows notifications. You can also say no and still use the app.

Android may then ask whether the app may keep running in the background without battery limits. Allow it if you want notifications to arrive on time.

## Connect the app

### 11. Scan the second QR code

**Why:** the app doesn't know your computer yet. Its first screen says **Enroll this device**, which means: connect this phone.

**Press:** first, on the computer, **Create** under **Device enrollment** in **Settings**. Then, in the app, **Enroll with a QR code**. Allow the camera if the phone asks, and point it at the QR code on the computer. Don't use the phone's own camera for this one.

![The first screen of the app. Enroll with a QR code is marked as the button to press.](images/phone-app-first.en.svg)

The QR code works once and for 10 minutes. If it's gone, press **Create** again.

### 12. Allow the phone on the computer

This step comes only with **Home Wi-Fi only**.

**Why:** nobody else should be able to connect a phone to your computer.

**Press:** compare the number on the phone with the number on the computer. If they're the same, press **Allow** on the computer. If not, press **Deny**.

The chat opens. Your phone is connected.

### If the phone can't scan the code

If you didn't allow the camera, the app says **The camera can't be used**. Press **Allow the camera** or **Open the phone's settings** to allow it. To enroll without the camera, follow these steps.

1. On the computer, press **Copy the enrollment text** beside the second QR code.
2. Send the text to your phone. Don't show it to anyone else, because it can connect a phone to your computer.
3. In the app, paste it into **Paste the enrollment text** and press **Enroll**. You can leave **Gateway address** empty.

## Change the language of the app

The first screen is in Korean on a Korean phone and in English on every other phone. Once connected, the app uses the language of the web page on your computer.

To change it, press **More** in the app, then **Language and notifications**, and choose **English** or **한국어** under **Language**. This changes the web page on the computer, too.

## Samsung phones: Auto Blocker

Many Samsung phones have a protection called Auto Blocker. It's on from the start on phones that came out with One UI 6.1.1 or later. It stops every app that doesn't come from the Play Store or the Galaxy Store, so it stops this one, too. You see a warning, and the app isn't installed.

Samsung explains what it does, and what you can do about an app you know is safe, on its own page: [Auto Blocker](https://www.samsung.com/us/support/answer/ANS10003636/). Decide for yourself whether you want that.

If you change Auto Blocker for the installation, turn it on again right afterwards: **Settings**, **Security and privacy**, **Auto Blocker**. While it's on, it also stops updates of this app.

## Turn the switch off again

You need this only if you turned on **Allow from this source** in step 4.

- **Samsung:** open **Settings**, **Security and privacy**, **More security settings**, **Install unknown apps**, choose your browser and turn the switch off. [Samsung's page](https://www.samsung.com/ae/support/mobile-devices/how-to-enable-permission-to-install-apps-from-unknown-source-on-my-samsung-phone/) shows it.
- **Other phones:** open the settings and search for "unknown apps". Choose your browser and turn the switch off. The names differ from phone to phone.

The app keeps working. At the next update your phone asks again.

## Update the app

When there's a new version, the app shows **New app version** with a **Download** button. Your phone then shows the windows from step 2 on again.

## What we saw and what we didn't

On January 1, 2027, we did steps 2 to 9 once, from the download to the installed app, on a virtual phone with Android 17 in Korean and with the Chrome browser. We saw the notification question and the app's first screen, too.

We haven't seen these yet:

- a Samsung phone. What this guide says about Samsung comes from Samsung's own pages.
- a phone with Android 16 or older. The switch in step 4 comes from Android's own texts.
- scanning the QR codes with a camera, and the steps after the first screen. They come from the app itself.
- the question about the battery in step 10, which also comes from the app itself.
- the windows in English. The names in this guide come from Google's own texts.

If your phone shows something else, read the window and don't press anything you aren't sure about. You can show it to the AI that helps you.
