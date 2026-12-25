# Security and privacy

Your purchasing records stay on your own computer. This page says how your data is kept safe, what leaves the PC and what remains your job, so that you can judge it for yourself.

## In short

- The app runs on your PC. There is no vendor cloud, no account with us and no usage tracking.
- Only that PC can open it until you decide otherwise, and then only over an encrypted connection.
- Every person has an account and a role. What a role may not do is refused by the server, not just hidden on the screen.
- Every change is recorded with who made it and when.
- The server needs only Node.js and no third-party packages. The pages include two small ones, for icons and barcodes, and load nothing from other websites.

## What leaves the computer

| What | When | What is sent |
| --- | --- | --- |
| Installation | Once, if Node.js or Python is missing | A download from nodejs.org and python.org |
| Checking for updates | Every 15 minutes, if you installed the suite | A request to GitHub. No business data. |
| News, government and weather checks | Only for places that an Admin adds | The public name and position of the place |
| European Central Bank exchange rates | Only if you turn on automatic rates | A request for the public list |
| Supplier messages | Only if you connect a forwarding service | The message, the order number and both company names |
| Backup copies to OneDrive, Google Drive or Dropbox | Only if you turn them on | The archive, which is not encrypted |
| Drafts of unfinished forms | Only if you connect Google Drive for drafts | The text typed so far, never passwords or files |

Everything else works without the internet. Fonts, icons, maps and these guides are part of the program.

## How accounts are protected

- Passwords need at least 12 characters. They are stored only as a scrypt hash with a random salt, so nobody can read them back.
- A sign-in lasts eight hours. The browser keeps it in a cookie that scripts and other websites can't use.
- More than eight tries in a minute are refused.
- Changing someone's role or password, or disabling the account, signs them out everywhere at once.
- The first Admin can only be created on the PC itself.

## How changes are protected

- **Two people.** The author, the last editor and the person who submitted something can't approve it. This holds for Admins too, unless you choose to work alone.
- **No silent overwriting.** If two people change the same record, the second one is told and keeps what they typed.
- **All or nothing.** A change is saved completely or not at all, even if the power fails.
- **A lasting record.** Orders are cancelled, receipts undone and accounts disabled. The app offers no way to delete them.
- **Suppliers are kept apart.** The server builds a separate view for each supplier. It contains only that supplier's issued orders.

## How the connection is protected

- By default the app listens only on `127.0.0.1`, which other computers can't reach.
- Opening it to a team needs HTTPS. The app refuses an unencrypted address.
- Requests from other websites are refused, and pages can't be shown inside another site.
- Uploaded documents are offered as downloads and never opened inside the app. Only PDF, PNG and JPEG files up to 3 MB are accepted.

## What remains your job

No program can do these for you:

- **The PC itself.** Anyone who can sign in to Windows as you can copy the records file. Use a good Windows password and turn on disk encryption, such as BitLocker.
- **The backups.** They are as readable as the original. Keep them private.
- **A way back in.** Make a [recovery code](people-and-access.md#forgotten-passwords) or a second Admin account. There is no other way around a lost Admin password.
- **Updates.** Leave them on, or check for new versions yourself.
- **The internet.** Don't open the app to everyone. Use a VPN, or limit access to the people you invite.

## Known limits

- There is no two-step sign-in, single sign-on or automatic password reset.
- The records file is not encrypted by the app. Disk encryption covers this.
- The installer is not signed yet, so Windows asks before it runs. [How to check the download](install.md#check-the-download).
- It is built for one team on one server. It has not had an outside security audit.

## Report a problem

Please don't describe a weakness in a public issue. [SECURITY.md](../../SECURITY.md) says how to report it privately.
