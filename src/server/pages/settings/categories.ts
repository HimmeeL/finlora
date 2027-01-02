/** Settings -> Categories: what income and spending are grouped by. */
import { input, inputId, Refused } from '../../ctx.ts';
import { q, rows, scalar, type Row } from '../../db.ts';
import { binForm, formDialog } from '../../dialogs.ts';
import { categoriesFor, owned } from '../../finance.ts';
import { flash, saveOnce } from '../../forms.ts';
import { each, html, type Html } from '../../html.ts';
import { dataNameIn, dn, t, tn } from '../../i18n.ts';
import type { User } from '../../auth.ts';
import { cardHead, CATEGORY_ICONS, colorPicker, field, icon, iconPicker, iconTile, optionLook, paletteKey } from '../../ui.ts';
import type { Tab } from './index.ts';

const NEW = { type: 'expense', icon: 'tag', color: 'green' };

/** A new category, or one that is changed. That one keeps its type, so that what is in it still fits. */
async function save(uid: number): Promise<void> {
    const id = inputId('id'), its = id ? await owned('categories', id, uid) : null;
    const name = dataNameIn(input('name', 50)), type = its?.type ?? (input('type') === 'income' ? 'income' : 'expense');   // ("Gaji" is kept as Salary)
    const sign = CATEGORY_ICONS.includes(input('icon')) ? input('icon') : NEW.icon, color = paletteKey(input('color'), NEW.color);
    if (!name) throw new Refused(t('Give the category a name.'));
    if (id && !its) throw new Refused(t('That category no longer exists.'));
    if (await scalar('SELECT COUNT(*) FROM categories WHERE user_id = ? AND type = ? AND name = ? AND id <> ?', [uid, type, name, id])) {
        throw new Refused(t('You already have a category called "{name}".', { name: dn(name) }));
    }
    await saveOnce(() => id ? q('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ? AND user_id = ?', [name, sign, color, id, uid])
        : q('INSERT INTO categories (user_id, name, type, icon, color) VALUES (?, ?, ?, ?, ?)', [uid, name, type, sign, color]));
    flash('success', id ? t('Category updated.') : t('Category "{name}" added.', { name: dn(name) }));
}

/** A category goes. What is in it goes to another one of the same type (move_to), or stays without one. */
async function remove(uid: number): Promise<void> {
    const its = await owned('categories', inputId('id'), uid), to = inputId('move_to') ? await owned('categories', inputId('move_to'), uid) : null;
    if (!its) return;
    if (its.is_system) throw new Refused(t('This category is used by transfer fees and cannot be deleted.'));
    if (inputId('move_to') && (!to || to.id === its.id || to.type !== its.type)) throw new Refused(t('Choose another category.'));
    const n: number = await scalar('SELECT COUNT(*) FROM transactions WHERE category_id = ?', [its.id]);
    await saveOnce(async () => {
        if (to) await q('UPDATE transactions SET category_id = ? WHERE category_id = ? AND user_id = ?', [to.id, its.id, uid]);
        await q('DELETE FROM categories WHERE id = ? AND user_id = ?', [its.id, uid]);
    });
    flash('success', n && to ? tn(n, 'Category deleted. {n} transaction is now in {name}.', 'Category deleted. {n} transactions are now in {name}.', { name: dn(to.name) }) : n ? tn(n, 'Category deleted. {n} transaction is now uncategorized.', 'Category deleted. {n} transactions are now uncategorized.') : t('Category deleted.'));
}

async function show({ id: uid }: User): Promise<Html> {
    const all = await categoriesFor(uid);
    const used = new Map((await rows('SELECT category_id, COUNT(*) AS n FROM transactions WHERE user_id = ? AND category_id IS NOT NULL GROUP BY category_id', [uid])).map((r) => [r.category_id, r.n]));
    return html`<div class="row-between wrap">
        <p class="text-2">${t('Categories group your income and spending in budgets and reports.')}</p>
        <button type="button" class="btn btn-primary" data-open="cat-modal" data-title="${t('New category')}" data-fill="${JSON.stringify(NEW)}">${icon('plus')} ${t('New category')}</button>
    </div>
    <div class="grid grid-2">${each({ expense: ['Spending', 'arrow-up-right'], income: ['Income', 'arrow-down-left'] }, ([name, sign], type) => html`
        <div class="card">
            ${cardHead(t(name), { sign })}
            <div class="card__body--flush"><div class="list">${all.filter((c) => c.type === type).map((c) => listRow(c, used.get(c.id) ?? 0))}</div></div>
        </div>`)}
    </div>
    ${formDialog({ id: 'cat-modal', title: t('New category'), does: 'category', ids: ['id'] }, html`<input type="hidden" name="tab" value="categories">
                <div class="seg" role="radiogroup">
                    <label class="seg--expense"><input type="radio" name="type" value="expense" checked><span>${t('Spending')}</span></label>
                    <label class="seg--income"><input type="radio" name="type" value="income"><span>${t('Income')}</span></label>
                </div>
                ${field('c-name', t('Name'), html`<input class="input" id="c-name" name="name" maxlength="50" required>`)}
                <div class="field"><span class="label">${t('Icon')}</span>${iconPicker('icon', CATEGORY_ICONS, NEW.icon)}</div>
                <div class="field"><span class="label">${t('Colour')}</span>${colorPicker('color', NEW.color)}</div>
                <span class="hint">${t("The type of an existing category can't be changed.")}</span>`)}
    ${formDialog({ id: 'cat-delete-modal', title: t('Delete category'), does: 'delete_category', ids: ['id', 'type'], small: true, save: html`${icon('trash')} ${t('Delete')}` }, html`<input type="hidden" name="tab" value="categories">
                ${field('c-to', t('Its transactions go to'), html`<select class="select" id="c-to" name="move_to" data-others><option value="">${t('Uncategorized')}</option>${each(all, (c) => html`
                    <option value="${c.id}" data-type="${c.type}"${optionLook(c.icon, c.color)}>${dn(c.name)}</option>`)}</select>`)}
                <span class="hint">${t('The budgets of this category are removed.')}</span>`)}`;
}

function listRow({ id, name, type, icon: sign, color, is_system }: Row, entries: number): Html {
    return html`<div class="list-row" data-key="c${id}">
        ${iconTile(sign, color)}
        <div class="list-row__main">
            <span class="list-row__title">${dn(name)}</span>
            <span class="list-row__meta">${tn(entries, '{n} transaction', '{n} transactions')}${!!is_system && html`<span class="sep"></span>${t('system')}`}</span>
        </div>
        <div class="list-row__actions">
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-open="cat-modal" data-title="${t('Edit category')}" data-fill="${JSON.stringify({ id, name: dn(name), type, icon: sign, color: paletteKey(color) })}" aria-label="${t('Edit')}">${icon('pencil')}</button>
            ${!is_system && (entries ? html`<button type="button" class="btn btn-danger-ghost btn-icon btn-sm" data-open="cat-delete-modal" data-title="${t('Delete {name}', { name: dn(name) })}" data-fill="${JSON.stringify({ id, type })}" aria-label="${t('Delete {name}', { name: dn(name) })}">${icon('trash')}</button>`
                : binForm({ action: 'delete_category', tab: 'categories', id }, t('Delete {name}? Its budgets are removed as well.', { name: dn(name) })))}
        </div>
    </div>`;
}

export const categories: Tab = {
    name: 'Categories', sign: 'category', forms: { category: save, delete_category: remove }, show, count: async (uid) => (await categoriesFor(uid)).length,
};
