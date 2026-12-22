# WordSv privacy notice

WordSv works without an account. Everything you do is then stored only on your own device.

## If you sign in with Apple or Google

To back up your progress and use it on several devices, you can sign in with your Apple ID or your Google account. WordSv then stores:

- the name and email address that Apple or Google shares with WordSv (with Apple you can choose “Hide My Email”, and WordSv then only sees a private relay address), and a user ID
- your learning progress: the words you have added, their review schedule, your settings, words and sentences you wrote yourself, and a daily count of reviews

This data is stored in Google Firebase (Authentication and Cloud Firestore, EU location). It is used only to sync your progress between your devices. It is not shared, sold or used for advertising, and WordSv uses no analytics or tracking.

Only you can read or change your data. The database rules (`firestore.rules`) allow each signed-in user access to their own record only.

## Moments and friends (removed)

WordSv used to have Moments: word stories shared with friends under a public username. That feature was removed in December 2026 and the app no longer shows or adds any of that data. If you used it, your username, profile and friendships stay in the database, not shown anywhere in the app, until you delete your account (below). Moments themselves expired after 24 hours.

Your email address was never shown to other users.

## Deleting your data

In the app: **Settings → Account & sync → Delete my account and data**. This removes your progress, username, profile, friendships and moments from the cloud and deletes your WordSv sign-in account. Progress on the device itself is removed with **Settings → Backup → Reset everything**.

Questions: open an issue in this repository.
