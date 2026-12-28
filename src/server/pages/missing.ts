/** An address that isn't here: an old link, or a typo. (Programs that ask for one get a plain "Not found", see web.ts.) */
import { Answer } from '../ctx.ts';
import { html } from '../html.ts';
import { t } from '../i18n.ts';
import { authPage, authTitle } from '../layout.ts';

export const missing = async (): Promise<Answer> => new Answer(404, authPage({ title: t('Page not found') }, html`${authTitle(t("This page isn't here"), t('The link may be old, or the address has a typo.'))}
        <a class="btn btn-primary btn-lg btn-block" href="/dashboard">${t('Back to Finlora')}</a>`));
