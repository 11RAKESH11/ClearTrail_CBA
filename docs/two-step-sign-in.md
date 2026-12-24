# Two-step sign-in

With two-step sign-in, a person signs in with their password and a 6-digit code from an app on their phone. Somebody who only knows the password cannot get in.

Customers and staff can turn it on themselves. The administrator can make it compulsory for staff.

## Turning it on

1. Open the menu under your name and choose **Two-step sign-in**.
2. Enter your password.
3. Scan the QR code with an authenticator app, for example Google Authenticator or Microsoft Authenticator. If that does not work, type the key into the app.
4. Enter the 6 digits that the app shows.
5. Save the ten recovery codes. They are shown only once.

From then on, ClearTrail asks for a code after the password, at every sign-in. The app on the phone needs no internet.

## The rules

| Rule | Reason |
| --- | --- |
| There is a new code every 30 seconds. The one before and the one after are accepted too | Typing takes time, and the clock of a phone can be a little wrong |
| Each code works once | Somebody who sees it cannot use it again |
| The code must follow within five minutes of the password | A forgotten sign-in page cannot be finished later |
| Five wrong passwords or codes within 15 minutes lock the user for 15 minutes | It stops quick guessing. A right password does not start the count again |
| After 20 wrong codes in a row, codes from the phone stop working. A recovery code starts them again | It stops slow guessing |
| Turning it on needs the password. Turning it off, or getting new recovery codes, needs a code | Somebody at an unlocked computer cannot change it |
| Turning it on ends all other sign-ins of this user | A thief who is already signed in is put out |

The last limit on guessing matters more than it seems. With the 15-minute lock alone, a thief who knows the password could try 480 codes a day, and would find a right one within a year in about 4 of 10 cases. With both limits, the chance is about 1 in 17,000 before the codes stop.

## When somebody knows your password

If somebody typed the right password but no right code, ClearTrail tells the owner at their next sign-in. It asks **Did you try to sign in?**, says when and how often, and offers **Change my password**. The question stays until it is answered.

## When the phone is lost

| What is left | What to do |
| --- | --- |
| A recovery code | Use it instead of the code from the phone. Then turn two-step sign-in off, and on again with the new phone |
| Nothing, as a customer | Go to the bank. A teller checks an identity document and resets it in **Customer lookup** |
| Nothing, as staff | Ask an administrator, who resets it in **Staff users** |

A reset signs the person out everywhere. After that the password alone is enough, until two-step sign-in is set up again. The audit log keeps who did the reset. For a customer, it also keeps that the teller confirmed the identity check.

[Demonstration deployment](deployment.md) says what to do if the only administrator has lost everything.

## For staff

**Staff users** shows who uses two-step sign-in. There the administrator can make it compulsory. Staff without it must then set it up before they can open any other page, even if they are already signed in. Administrators have to use it themselves first, so that they cannot lock themselves out.

## Why it is built this way

| Decision | Reason |
| --- | --- |
| Codes from an app, not by SMS | An app is free, needs no phone signal, and works with every phone |
| The public standard [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238.txt) | Every authenticator app follows it. ClearTrail is tested with the examples in the standard |
| The key of each phone is encrypted in the database | A stolen copy of the database is not enough to make codes. The key for the encryption comes from `JWT_SECRET`, which is not in the database |
| The QR code is drawn in the browser, with the package `qrcode.react` | A website that draws QR codes would see the key |
| Recovery codes are stored like passwords, only as Argon2id hashes | Nobody at the bank can read them |
| Nothing but a five-minute ticket is given out after the password | The ticket opens no page and can only be exchanged together with a right code |
| Optional for customers | They can decide. A bank could make it compulsory, as CommBank does |
| No "trust this computer" | It keeps the rule simple: no code, no sign-in |

The limits on guessing, the single use of each code and the hashed recovery codes follow [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/authenticators), the American standard from July 2025. NIST allows at most 100 wrong codes in a row. ClearTrail stops at 20. Telling the owner about a right password without a code is advice from [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).

## Compared with real banks

- **Australia.** At [CommBank](https://www.commbank.com.au/digital-banking/netbank/multi-factor-authentication.html), customers approve a sign-in on the website in the bank's app, and cannot opt out. If they answer "No, it wasn't me", the attempt is blocked and the bank helps them to change the password. ClearTrail also asks and offers a new password, but only at the next sign-in, because it cannot send messages to a phone.
- **India.** Since April 2026, the [Reserve Bank](https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12898&Mode=0) requires two factors for digital payments, apart from a list of exceptions. Online, at least one of them has to be new each time. The rule is about payments, not about signing in. ClearTrail protects the sign-in. Asking for a code for each payment would be a next step.

## Limits

- **A false website can still ask for the code** and use it at once. NIST says that typed codes do not protect against this. Passkeys would.
- **It protects the sign-in, not a payment.** A thief at a computer where the customer is signed in can still pay. The [payment warnings](payment-warnings.md), alerts and [fraud reports](fraud-reports.md) are there for that.
- **The reset is the weakest point.** If a teller does not really check the document, a thief can talk their way in. The audit log only shows afterwards who did it.
- **Somebody who knows the password can make the codes stop,** by typing 20 wrong ones. The owner then needs a recovery code, and is told what happened.
- **The warning appears only inside ClearTrail,** in the browser tab of the next sign-in. If this tab is closed without an answer, only the audit log still shows it.
- **The clocks must be right.** If the server or the phone is more than about 30 seconds off, the codes do not match.
- **If `JWT_SECRET` changes, all phones have to be set up again.** Recovery codes still work.

## Where the code is

| Part | File |
| --- | --- |
| The codes, from RFC 6238 | `apps/api/src/auth/totp.ts` |
| Encrypting the key of a phone | `apps/api/src/auth/secret-box.ts` |
| Checking a code, the limits and the recovery codes | `apps/api/src/auth/two-step.ts` |
| Signing in with the second step: `POST /api/v1/auth/login/code` | `apps/api/src/routes/auth.ts` |
| Turning it on and off, resets and the rule for staff | `apps/api/src/routes/two-step.ts` |
| Tables `two_step_sign_in` and `sign_in_policy` | `apps/api/src/db/migrations/0021_two_step_sign_in.ts` |
| The page for turning it on and off | `apps/web/src/pages/TwoStepPage.tsx` |
| The second step on the sign-in page | `apps/web/src/pages/SignInPage.tsx`, `apps/web/src/components/CodeForm.tsx` |
| The question about unknown sign-ins | `apps/web/src/components/UnfinishedSignInDialog.tsx` |
| Resets by a teller or an administrator | `apps/web/src/components/ResetTwoStepDialog.tsx`, `apps/web/src/components/CustomerTwoStep.tsx`, `apps/web/src/pages/StaffUsersPage.tsx` |
| Tests | `apps/api/test/totp.test.ts`, `apps/api/test/two-step.test.ts`, `apps/web/src/pages/TwoStepPage.test.tsx` |
