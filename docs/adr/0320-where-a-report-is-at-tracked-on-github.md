# ADR 0320: Where a bug or an idea is at, tracked on GitHub

- **Status:** accepted
- **Date:** 24 December 2026
- **Asked for by:** Colly, 24 December 2026 ("create a status for them, probably in GitHub, where the status can be tracked and that
  information fed back to the users who reported them in the app"), who chose the app's own repository over a new private one
- **Builds on:** [ADR 0317](0317-bugs-and-ideas-from-a-freelancers-page.md) (the reports) and
  [ADR 0319](0319-screenshots-with-a-report.md) (their screenshots)

## Context

A report was open, done or not being done, and only the office could say which. The work itself happens on GitHub, so someone had to
remember to go back to the app and say so. The repository is public: anyone can read its issues.

## Decision

1. **Five steps**: Sent, Looking into it, Being built, Live, Not doing. The office and the sender read the same words.
2. **The sender reads it on their page**: beside each thing they sent, with the day it moved, and in one line at the way to it near
   the foot of their page. Something live or not being done is in that line for two weeks. Nothing is emailed or texted.
3. **Each report still going has an issue** in the app's own repository, opened by the server.
4. **The issue says nothing that was sent.** Only which of the two it is, and that it's read under Admin › Reports, where the issue's
   number is beside it. No name, no words, no device, no screenshot, no id.
5. **Moving either moves both.** On GitHub, the labels `looking into it` and `being built` say the step; closing it is Live, and closing
   it as not planned is Not doing. The server looks every two minutes, and tells GitHub at once of a move made in the app. It keeps
   where the two last agreed, so whichever has moved since wins; if both have, GitHub does.
6. **Live means the app has it.** An issue closed by a fix reads Being built until a copy of the server that started after it was closed
   is running, as a merge takes some minutes to go live.
7. **A key of its own**, `GITHUB_ISSUES_TOKEN`, that may read and write this repository's issues and nothing else. Without it, everything
   but GitHub works. Admin › Status says how it stands.

## Consequences

- Only people who can write to the repository can label or close an issue, so nobody passing by can move a report. Anyone can comment;
  the app doesn't read comments.
- A person working on an issue has to open the app to read what was sent.
- The key runs out on the day chosen when it's made, and Admin › Status says when it stops working.
- A server that restarts between a fix being merged and it going live says Live a few minutes early.
