# Feedback stays private and is never filed to GitHub

Issue #282 asked for in-app Feedback to open an issue on the repo. The repo is public, and users write about their money, Vehicles and Household, so Feedback is stored in Adulting's own database and only Administrators see it in the admin area. Any worth acting on is turned into an issue by hand, written by the maintainer without the user's words or details.

## Considered Options

- **File each piece of Feedback as a public issue**: it would be public and indexed as soon as it was sent. The server would need a GitHub token, the privacy policy would have to name GitHub, spam would land in the repo, and the user couldn't be answered privately.
- **Store it and also file an anonymised issue automatically**: this has the same token, privacy and spam costs, and it only saves the maintainer from copying by hand.

## Consequences

- Nothing in Adulting talks to GitHub, and the privacy policy's list of services doesn't change.
