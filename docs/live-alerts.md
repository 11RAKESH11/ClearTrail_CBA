# Live alerts

When a payment raises an alert, or a customer [reports a payment](fraud-reports.md), it appears on the investigator's screen within about five seconds. Nobody has to reload the page.

## What staff see

| Where | What happens |
| --- | --- |
| The bell in the header | Counts the alerts that are new to this person. Its list shows up to 20 open alerts, newest first |
| A message at the bottom right | Names the customer and the reason, with a button that opens the alert. It closes after 10 seconds, and waits while the mouse is on it |
| The alert queue | The alert appears in the table. A dot marks alerts this person has not seen |
| An alert that is already open | A bar says that the alert has changed, with a **Reload** button. The page never changes by itself while someone is reading or typing |

If the check fails for more than 10 seconds, the bell shows "!" and says that new alerts cannot be checked. It recovers by itself.

## Who is told

| Role | Told about |
| --- | --- |
| Investigator | Open alerts that nobody has claimed, and their own |
| Supervisor | All open alerts, because supervisors hand them out |
| Customer, teller, administrator | Nothing. They have no bell, and the server refuses the request |

## What counts as new

An alert is new to a person if it was raised, or another payment or report was added to it, after they last opened it or last closed the bell's list. If one investigator has seen it, it is still new to the others.

The order numbers in the audit log decide this, not the time. The database and the worker each read a clock, and two clocks can disagree. An alert could then be missed or shown twice. The audit log gives out its numbers one at a time, in the order things happened.

Only one number is stored for each person: how far they have read. Who opened which alert was already in the audit log.

## How it works

1. The payment is saved together with a task for the worker.
2. The worker looks for tasks every second, runs the rules and raises the alert.
3. The browser asks the server every 3 seconds whether anything is new.

A customer's report skips the first two steps. It is saved together with its alert.

In seven test payments, the staff screen changed between 1.2 and 4.4 seconds after the customer confirmed.

## Why the browser asks

The other way is a WebSocket, a connection that stays open so that the server can send news itself. It would save at most three seconds. It would also need its own sign-in checks, its own handling of lost connections, and a way for the worker to reach the API, because the two are separate programs. Asking uses the same sign-in, permissions and error handling as every other request.

The cost is small. Measured on 23 December 2026 on the development laptop, 60 checks per role, slower role shown:

| Open alerts | Typical check | 95% of checks within |
| ---: | ---: | ---: |
| 9 | 10 ms | 17 ms |
| 1,009 | 19 ms | 42 ms |

Successful checks are left out of the server log, because they would hide everything else. Failed checks are logged.

## Two windows of the same person

The browser renews its sign-in with a token that works only once. If two windows send the same token, the server treats it as stolen and signs both out. Because every staff window now asks every 3 seconds, two windows would often renew at the same moment. So the windows of one browser take turns.

This was tested by renewing in two windows at the same moment, five times. Both stayed signed in. Without taking turns, the first try ended the sign-in.

## Limits

- **Only visible windows ask.** For a demonstration, put the two windows side by side. A window that another one covers completely can count as hidden. It catches up when it is shown again.
- **Only alerts are announced.** The bell does not say that an alert was assigned to someone or that a supervisor returned a request.
- **Other changes take longer.** The queue shows a colleague's claim or a new ML score within 15 seconds. The dashboard does not update by itself.
- **Nothing leaves the app.** There are no emails or phone messages.
