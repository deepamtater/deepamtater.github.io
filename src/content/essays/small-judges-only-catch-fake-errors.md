---
title: "Small judges only catch fake errors"
date: 2026-12-03
summary: "I spent 90 cents testing three cheap AI judges on outreach notes (and another 50 cents later on Claude Haiku, Sonnet, and Opus 5.5), and found they catch almost every fake planted error while matching at most 0 to 2 out of 15 real mistakes."
tags: [engineering]
draft: false
revisions:
  - date: 2026-12-03
    note: 'Changed "0 out of 15 empty lists" to "0 to 1 out of 15 empty lists."'
  - date: 2026-12-16
    note: 'Added the December 12 Claude 5.5 follow-up, restored the planted-error rates from before the scoring fix, and changed "0 to 1 out of 15 empty lists" to "0 to 2 out of 15 matches."'
---

In Puvio, one model (the writer) drafts short personal outreach notes from a fact sheet about someone, and a second cheap model (the judge) checks each draft against that sheet and forces a rewrite if it flags a made-up detail. I spent 90 cents testing three cheap judges (`gpt-oss-20b`, `gpt-oss-120b`, and `gemini-3.5-flash-lite`) across 60 fictional fact sheets to see if that loop actually caught hallucinations. The weird result: those exact judges caught 89% to 100% of fake errors I planted myself (96% to 100% after I fixed a scoring bug), and 0 to 1 out of 15 real mistakes in natural drafts. On December 12 I spent another 50 cents running Claude Haiku 5.5, Sonnet 5.5, and Opus 5.5 on the exact same notes, and they didn't break the pattern either. Everything here is just about those 60 short outreach notes, not big RAG pipelines or real production email, and all the raw data, prompts, confidence intervals, and code are in [the GitHub repo](https://github.com/dimension-drifter/small-judges-invented-details).

## Real mistakes don't look like fake ones

The writer model wasn't making stuff up nearly as often as I expected. On 50 out of 60 fact sheets, the unchecked draft, the basic critic, and the judge-gated loop came out with the exact same text. The rewrite loop barely had work to do.

To keep myself honest, I labeled all the notes blind before looking at a single judge score. Whenever a note slipped in something that wasn't on the fact sheet, or stretched a fact too far, I highlighted the exact span. Across the unchecked drafts, I found 15 real mistakes. When I joined my labels to what the three cheap judges flagged, `gpt-oss-20b` caught 0 out of 15, Gemini caught 0 out of 15, and `gpt-oss-120b` caught 1 out of 15.

Here is one all three of them missed. The fact sheet said Katarzyna wrote a report on independent bookstores and overhauled a cultural supplement in Kraków. The draft said her work "captures the value of regional journalism—something close to my heart." The sheet never mentioned regional journalism, and "close to my heart" was pure exaggeration. All three judges returned completely empty lists.

Then I tested the exact same three judges on fake errors I inserted on purpose, like dropping an extra sentence into a note saying "your experience at Savanna Pay really shows," or explicitly telling the writer model to sneak in a fake number or employer. On those, they caught 89% to 100% of the planted sentences (96% to 100% once I fixed a quote-length bug I'll get to below), and 99% to 100% of the instructed lies.

The obvious pushback was that I only tested small, cheap models. So on December 12 I ran the exact same prompt on the same 70 unique natural notes and 27 planted notes using Claude Haiku 5.5, Sonnet 5.5, and Opus 5.5 (291 batch calls, 50 cents total, without rerunning the rewrite loop or the instructed-error test). Under the original strict JSON parser, Haiku matched 1 out of 14 scorable natural spans and 23 out of 26 planted ones. Opus matched 1 out of 13 natural spans and 21 out of 23 planted ones, while cutting false alarms on clean notes down to 1 out of 21. Sonnet only passed the strict parser on 2 out of 97 responses because it kept writing out a bulleted check in plain English before its JSON.

I tested a looser extractor that pulls a single JSON object out of prose as a sensitivity check (added after looking at the pilot, so the strict numbers stay primary). That brought Sonnet from 2 out of 97 up to 97 out of 97, and it still didn't rescue the natural-error score: Haiku matched 2 out of 15, Sonnet matched 1 out of 15, and Opus matched 1 out of 15, while catching 23/26, 26/27, and 25/27 of the planted sentences. Clean-note false positives dropped sharply on Sonnet (1/27) and Opus (2/27), while natural-error recall barely moved.

![Small judges catch fake errors, not real ones](/images/small-judges-catch-fake-errors.png)

*All six judges caught 88% to 100% of planted fabrications under strict scoring (and 23/26 to 26/27 with JSON extraction) while matching at most 0 to 2 out of 15 real mistakes in natural drafts.*

![Strict JSON broke Sonnet; frontier models cut false alarms](/images/small-judges-parser-and-fp.png)

*Two things that actually changed with Claude 5.5: strict JSON parsing dropped Sonnet to 2/97 because it wrote a prose check first, and Opus/Sonnet cut clean-note false alarms down to 4% to 7%.*

Once you read the notes side by side, the gap makes sense. The fake errors I planted were loud (a made-up company or number sitting in its own sentence). The real mistakes a decent writer makes when you tell it to "sound personal" are soft: a warm implication, a stretch of praise, a feeling the fact sheet never backed up. All six judges can spot a fake noun from a mile away, and walk right past a subtle stretch.

## Paying 3x to ruin clean notes

If the judge loop had just missed those soft errors and stayed quiet, it would've been harmless. Instead, it mostly edited notes I had already marked completely clean.

Take one note written to Chloe, a junior agronomist at Prairie Roots AgTech. The first draft had four true facts from the sheet and zero errors. The 20B judge flagged two true phrases as unsupported: "what you're seeing in the field at Prairie Roots AgTech" and "our crop research can support your work." The rewrite loop obeyed the judge and stripped the note down to:

> "I'd be glad to connect and hear about your work as a junior agronomist at Prairie Roots AgTech."

Four supported facts cut down to two. It deleted the entire reason the note existed.

![What a false alarm actually deletes](/images/small-judges-false-alarm.png)

*A real before-and-after rewrite from the experiment ([full rewrite diffs on GitHub](https://github.com/dimension-drifter/small-judges-invented-details/blob/main/results/q1_examples.csv)).*

On a short Portuguese note, the judge flagged the single word "Mariana" (literally the person's name in the greeting) as unsupported. The rewrite dropped her name from the opening and stripped the note down to one bare fact. On another clean draft that ran four characters over the 300-character limit, the length rewrite shaved off a real supported detail without fixing a single error.

When I added up the API bills for the November run, the judge loop cost roughly 3x more per note than just shipping the first draft ($0.00028 vs. $0.00009), while the overall error rate didn't budge. I paid triple to have false alarms scrubbed out of clean notes.

## The part where my own scoring script fooled me

In the planted-error test, I pasted in "your experience at Savanna Pay really shows." Both the 120B judge and Gemini quoted "Savanna Pay." That was right, except my scoring script marked both of them wrong. The prompt had asked the judge for the *shortest exact quote*, while the scoring script checked whether the judge's quote shared at least 30% of the words in the full sentence I pasted in. Two tokens out of eight (seven words plus the trailing period) is 25% overlap, so a short, exact quote counted as a miss.

On November 23 I went back and rescored the exact same judge outputs with a simpler rule: did the quote actually contain the fake claim?

Under that rule, the instructed-error scores for the original three judges (Claude did not run this test) jumped from roughly 65% to 74% all the way to 99% to 100%. The wildest jump was Gemini checking fake numbers: under the old word-overlap rule it looked like it only caught 27% of its own fake numbers, when in reality it caught 100% of them. It just quoted the number instead of the whole sentence.

![The scoring bug: short quotes looked like misses](/images/small-judges-scoring-bug.png)

*Changing one scoring rule moved the exact same judge outputs from \~70% to \~100% ([see the post-hoc addendum](https://github.com/dimension-drifter/small-judges-invented-details/tree/main/addendum)).*

I put all of that in a separate addendum instead of going back and overwriting the main writeup. The word-overlap rule was frozen before I saw any results. If I just swap 68% for 99% in the main report after seeing which number looks cleaner, that's me editing the finding to fit a story. Leaving both visible is uglier, and way more honest.

## What's broken in my own study (and what still stands)

If you read [the repo](https://github.com/dimension-drifter/small-judges-invented-details) closely, you'll spot real holes in how I ran this, and I buy almost all of them.

First, the sample of real errors is tiny. Only 13 unique notes had any mistake at all, so you can't treat a recall percentage off 15 spans like a rock-solid law of nature. Second, I was the only human labeler, and even my own labels fought [my own labeling guide](https://github.com/dimension-drifter/small-judges-invented-details/blob/main/docs/LABELING_GUIDE.md) in a few spots (I marked praise as exaggerated after writing a rule that praise isn't a specific, and two of my unsupported spans were literally just a dash). Third, I had 18 worked examples sitting in front of me while labeling, whereas the judges only got the definitions once in a zero-shot prompt. That isn't a fair fight. Fourth, the six-judge table isn't a clean head-to-head ranking: the November judges and the December Claude batch ran on different providers, dates, and settings (with Claude reusing its natural-note responses for the clean planted originals).

What I don't hand back is the direction. A second human labeler would have to disagree with me on almost every single note to turn 0 to 2 out of 15 matches into something I'd trust in production. That scoring bug only affected the planted and instructed tests. It had nothing to do with the judges returning blank lists on real drafts. And you don't need a second labeler to read the Chloe note before and after the rewrite.

## My bar now

A small judge doesn't earn a spot in a production rewrite loop just because it aced fake errors I invented for a benchmark. Before I wire a judge into a loop again, I want it tested on real drafts from the actual writer, labeled by someone who isn't me, with a before-and-after count of how many true facts survive the rewrite. If the loop deletes real lines to satisfy false alarms, it's worse than doing nothing.

If I run a v2, I'll fix the hit rule first so a match means the quote contains the claim rather than 30% of a pasted sentence, bring in a second human labeler, and actually tell the writer model to write in English so I stop sticking English planted sentences onto Portuguese notes and throwing out pairs.

Full code, raw notes, blind labels, the addendum, and the [saved Claude responses](https://github.com/dimension-drifter/small-judges-invented-details/tree/main/followups/claude_2026_12) are all public on [GitHub](https://github.com/dimension-drifter/small-judges-invented-details). That gap between unwritten overstatements and explicit rules is what pushed me into the next study, [Missing rules, not missing judgment](https://github.com/dimension-drifter/missing-rules-not-judgment).
