/**
 * Match results and winners are not in the index and the models invent them.
 * Asked who won the 2024 championship, three runs named three different
 * alliances, all wrong, with a rule in the prompt forbidding it. So the question
 * never reaches a model. Award questions do: what an award rewards is documented.
 */
const ASKS_WINNER = /\b(who|which teams?|what teams?)\b.{0,40}\b(won|wins?|winners?|champions?|finalists?)\b|\bwinners? of\b/i;
const FTC_EVENT = /\bftc\b|\bfirst (tech|championship)\b|\bworlds\b|\brobotics\b|\b(regional|state|qualifier|premier) (championship|event|tournament)\b/i;

export const isResultsQuestion = (question) =>
  ASKS_WINNER.test(question) && FTC_EVENT.test(question) && !/\bawards?\b/i.test(question);

export const RESULTS_REPLY = `Sharp AI does not store match results, so it will not guess at winners. These two sites have them:

- [FTC Events](https://ftc-events.firstinspires.org), the official results from *FIRST*. Pick the season, then the event.
- [FTC Scout](https://ftcscout.org), which also lists each team's matches and awards.

To look up one team here, ask about it by number, such as "who is team 11212".`;
