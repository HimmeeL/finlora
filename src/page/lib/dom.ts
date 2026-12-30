/* Finding things on the page. $() and $$() know from the selector what they find: $('form') is a form, and
   $$('.card input[name="id"]') are input fields. Where it doesn't say so, name it: $<HTMLInputElement>('#p-email'). */

type Last<S extends string> = S extends `${string} ${infer R}` ? Last<R> : S;
type Cut<S extends string, C extends string> = S extends `${infer A}${C}${string}` ? A : S;
type Tag<S extends string> = Cut<Cut<Cut<Cut<Last<S>, '['>, ':'>, '.'>, '#'>;
export type Found<S extends string> = string extends S ? HTMLElement
    : S extends `${string},${string}` ? HTMLElement
    : Tag<S> extends keyof HTMLElementTagNameMap ? HTMLElementTagNameMap[Tag<S>]
    : Tag<S> extends keyof SVGElementTagNameMap ? SVGElementTagNameMap[Tag<S>]
    : HTMLElement;

export interface FindOne {
    <S extends string>(sel: S, root?: ParentNode): Found<S> | null;
    <T extends Element>(sel: string, root?: ParentNode): T | null;
}
export interface FindAll {
    <S extends string>(sel: S, root?: ParentNode): Found<S>[];
    <T extends Element>(sel: string, root?: ParentNode): T[];
}

export const $ = ((sel: string, root: ParentNode = document) => root.querySelector(sel)) as FindOne;
export const $$ = ((sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll(sel))) as FindAll;

/** Writes another text into an element. Only the letters change where that is possible: a new text in the place of the old one makes
 *  the browser look through the rules of the whole page again, too much for a figure that counts up with every picture of the screen. */
export const write = (el: Element, text: string) => {
    const now = el.firstChild;
    if (now && now === el.lastChild && now.nodeType === Node.TEXT_NODE) now.nodeValue = text; else el.textContent = text;
};

/** What an event happened to. (Only for events of elements, which all of ours are.) */
export const target = <T extends HTMLElement = HTMLElement>(e: Event) => e.target as T;
