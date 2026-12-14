import {commandText} from './commands.ts';

// A feature list often reads like a series of commands. In a pitch they
// describe the game, unless the developer also asks to begin production.
const pitch=/^(?:i (?:want|wanna|would like|have an idea|am thinking)|i'(?:d (?:like|love)|m thinking)|my (?:game )?idea|what if|help me (?:design|brainstorm|plan|come up with|think of)|brainstorm|imagine)\b/;
const begin=/(?:^|[.!;,] | (?:and|then) )(?:(?:please|now|let's|go ahead and) )?(?:(?:build|start building) (?:it|(?:the|this|that|a) (?:game|demo|prototype|poc))|start (?:the build|development|production)|execute the plan|make it playable)(?=$|[.!?,;]| (?:now|please|in|with|and)\b)/;
const pivot=/^(?:actually|instead|on second thought|i(?:'ve)? changed my mind|i know what i want|scratch that)[,.!: ]+/;
// Require a whole game as the requested object. "A menu for my game" and
// "a game menu" both describe a feature of the current design.
const replacement=/\b(?:i (?:want|would like)|i'd (?:like|rather)|let's|we should)(?: (?:to )?(?:make|create|design|try|build))? (?:a|an) (?:(?!(?:in|on|to|with|for|of|the|my|our|this) )[\w'-]+,? ){0,8}(?:game|prototype|platformer|rpg|simulator|roguelike)(?=$|[.:,;!?]| (?:where|with|about|like|that|in|for|instead|set|called|inspired|using)\b)/;
const restart=/^(?:(?:forget|scrap|drop) (?:that|the|this|our) (?:game )?(?:idea|concept)|switch to a (?:new|different) (?:game(?: concept)?|concept|idea))(?=$|[.:,;!?])/;
const designText=(input:string)=>commandText(input).replace(/^i actually /,'actually i ');
const replacing=(text:string)=>restart.test(text)||pivot.test(text)&&replacement.test(text);

// Changing design context is narrower than discussing a game. An opening
// pitch or an adjustment to one feature must not discard prior decisions.
export function changesConcept(input:string):boolean{
  return replacing(designText(input));
}

export function designDiscussion(input:string):boolean{
  const text=designText(input);
  return !begin.test(text)&&(pitch.test(text.replace(pivot,''))||replacing(text));
}
