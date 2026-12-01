# ADR 0234: Grades on skills, in place of one level

- **Status:** accepted
- **Date:** 30 November 2026
- **Asked for by:** Colly, 30 November 2026: "For the crew can we get rid of the level and instead add a grading structure to
  the skills/roles? Using the skills chips and assigning the level values to that? This is mainly to tie into the crew quoting
  tab to help automate the selection of crew that suit based on their skills needed for the role." Colly chose five grades,
  with Trainee, from the mockups shown the same day.
- **Replaces:** the level of [ADR 0025](0025-crew-profiles-and-bringing-in-the-list.md), except for what it says about applicants.
- **Builds on:** skills as picks ([ADR 0063](0063-skills-as-picks.md)).

## Context

A person had one level, 0 to 5, meaning how much the office preferred them. It said nothing about what they were good at: a
lighting operator who can also push a flight case was "Level 3" at both. On the live app it had hardly been used: of 106
people, 102 were on the default Level 1 and 4 on Level 5, and 86 had no skills at all. To have the app suggest who suits a role,
it has to know how well each person does each thing.

## Decision

1. **Five grades, on each skill:** Trainee, Junior, Mid, Senior, Lead, or not graded. Each has one line saying what it means
   (`GRADE_MEANS`), shown where it is picked, so two people in the office grade alike. Kept as numbers 1 to 5 so "Senior or
   above" is a comparison; said in words on every screen.
2. **Kept on the person** as `skillGrades`, under each skill in small letters, so "LX  Op" and "lx op" are one. A grade goes
   with its skill: take the skill off and the grade goes; put it back and it starts not graded.
3. **Its own command, `person.grade`,** so the history says "Graded Dara Quinn as LX op: Senior", and a grade is changed in
   one press without sending the rest of the person.
4. **Graded on the person's page,** in a Skills card: each skill is a button with its grade as rising bars and a word. Pressing
   one opens its five grades under the list, in the page (no pop-up, no scroll inside the page). A press saves, and says so with
   the brief green tick. Where five words don't fit side by side (a 320px phone) they stack.
5. **The office's own.** Grades are sent to whoever the level was sent to and left out for everyone else (`levelHidden`): crew
   never see how they are graded, on their page or anyone's.
6. **The level is no longer shown or set.** What stays of it is whether someone is vetted: 0 is still an applicant, out of
   Offer until marked as vetted (ADR 0025, ADR 0190). The person's form has a tick, "An applicant, not vetted yet"; the crew
   list filters by vetted or not while anyone is an applicant, and no longer sorts by level.
7. **An old level stands for a first grade** on each of that person's skills until the office grades it: Level 2 Junior, 3
   Mid, 4 and 5 Senior. Never Lead: nobody runs a department on the strength of a number that meant "preferred". Level 1 was
   everyone's default, so it says nothing. This is read (`gradeOf`), not rewritten, so no record changes until someone grades
   it; a grade the office clears is kept as cleared, so the old level doesn't grade it again. The crew list's Preferred and
   Onboarded flags still come in as levels 3 and 2, so they arrive as Mid and Junior.
8. **Combining two people** keeps the higher grade of each skill, each person's old level counted for their own skills only.

## Step 2, 1 December 2026: one skill across everyone (1.277.0)

Colly's go, 1 December. Live, 86 of 106 people have no skill at all and nobody is graded, so the work is the office's, and
grading is a comparison: is Cian as good an LX op as Aoife? One person's page can't answer that.

9. **Crew › Skills** (`#crew/skills`, under Also here, for those who change crew) lists every skill anyone not archived has,
   each once whatever its case or spacing, with how many have it and how many are left to grade: the most left first, so the
   list is the grading still to do. The trade's usual roles nobody has yet are under it.
10. **A skill's page** (`#crew/skills/<skill>`) has a row for each person who has it, by name, with what the office goes on
    (department, how many jobs with us in the role, when the last was), what their grade means, and the same five-grade
    choice as on a person's page. A press saves at once and says so on that row. Rows keep their order as they are graded, so
    none moves under a thumb. On a phone the grades go under the name, five across; at a desk they sit to the right.
11. **Adding someone to the skill** is on the same page (`person.skill`): one more skill on that person, in the page's
    spelling, not graded. It adds nothing when they have it already, and is refused for someone archived or already at
    thirty skills. Taking a skill off stays on the person's own form.
12. A person's page links each skill to its page ("Everyone as LX op").

## Step 3, 1 December 2026: the grade a role needs, and suggested crew (1.278.0)

Colly's go, 1 December. This is what the grades were for: the office says how good someone has to be for a role, and Offer
puts the people who are that good, and free, in front of it.

13. **A call can say the lowest grade that suits its role** (`gradeNeeded`, 2 Junior to 5 Lead; none is any). It is asked
    on Add a role and Change the call as one choice, Any, Junior, Mid, Senior, Lead, each meaning that or above. Trainee is
    not offered: Trainee or above is everyone graded, which Any says. Under the choice, what it does with the crew list as
    it is: "Senior or above: 3 of the 6 people who do LX op". The call's line says it.
14. **It refuses nobody.** The grade only orders who is suggested. Anyone can still be offered the call from the search, as
    before, and the server checks no grade on an offer: the office knows things a grade doesn't.
15. **Offer suggests, above its search.** Of those not yet asked who have the call's role as a skill and hold any
    certificate it needs: *Suggested* are at the grade (anyone who does it, when any will do) and free on its days, the
    highest grade first, then whoever has done the role most with us, then by name; *Could do it* are free but below the
    grade or not graded yet; *Not free* suit it but have a day off or another job then, with the reason. Each row has
    Pick, and "Pick the top N" picks the first N suggested, N being the places not yet asked for.
16. **Nobody is ever picked for the office, and Pick sends nothing.** An offer emails a real calendar invite, so a pick only
    moves someone to "To offer it to", where the form already says they are not offered yet; Offer is still the one press.
17. **Crew are not sent it.** The grade a role needs goes with the grades: a reader who isn't sent people's grades isn't
    sent a call's either, and only those who change crew, and are sent grades, see the field.
18. A role nobody left to ask has as a skill says so, with a link to that skill's page to add the people who do it.

## Step 4, 1 December 2026: who is free, on a quote's crew lines (1.279.0)

Colly's go, 1 December. A quote prices crew before anyone is asked; this says, while it is being priced, whether they can
be found.

19. **Under each crew line of a draft quote**, where a kit line says what is short: how many people have the line's role
    as a skill, at the grade its call needs, with nothing in the way on its days (no day off, not booked on or offered
    another job), and the first three by name, highest grade first. A line built from a call uses that call's days and
    grade and leaves out whoever is already on it; a line typed in uses the job's days at any grade. The grade stays on
    the call: a quote line carries none of its own.
20. **Quiet when there are enough, amber when there are too few or none**, with how many more could do it below the grade
    or not graded yet. A role nobody has as a skill says nothing until its line is opened, where it links to that skill's
    page: live, most people have no skills yet and most calls are for "Crew", so anything louder would turn every quote
    amber and teach the office to ignore it.
21. It counts and names; it never picks, holds or asks anyone. Travel, subsistence and accommodation lines, and jobs whose
    days are past, say nothing.

## Consequences

- "How much we prefer them" as a single number is gone. If the office misses it, it is a different fact from skill and would
  come back as its own mark, not as a grade.
- Until step three, the Offer picker no longer puts higher levels first; it says each skill's grade on the person's line.
- The `level` field and `person.level` stay in the data and the history; an older history entry still reads "Moved … to Level 3".
