// De bout en bout : vrai navigateur, vrai serveur, vrai PostgreSQL, PWA compilée avec son service worker.
import { expect, test, type Page } from '@playwright/test';

const password = 'phrase-de-passe-solide';

function uniqueEmail(): string {
  return `athlete-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
}

async function register(page: Page, email: string) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/connexion$/);
  await page.getByRole('button', { name: 'Commencer : créer un compte' }).click();
  await page.getByLabel('Prénom ou pseudo').fill('Alex');
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel(/^Mot de passe/).fill(password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await expect(page.getByRole('heading', { name: 'Bonjour, Alex' })).toBeVisible();
}

const syncPill = (page: Page) => page.getByRole('link', { name: /État de synchronisation/ });

/** Lignes d'une table telles que stockées sur le serveur (interrogées en boucle : la synchro est temporisée après chaque modification). */
async function serverItems(page: Page, table: string): Promise<Array<Record<string, unknown>>> {
  const response = await page.request.get(`/api/v1/${table}`);
  return response.ok() ? (await response.json()).items : [];
}

/** Attend que le service worker contrôle la page (la première visite nécessite un rechargement). */
async function ensureServiceWorker(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  }
}

test('saisie hors ligne puis synchronisation au retour du réseau', async ({ page, context, browser, baseURL }) => {
  const email = uniqueEmail();
  await register(page, email);
  await expect(syncPill(page)).toContainText('Synchronisé');

  // ---- Pesée ----
  await page.goto('/corps?nouveau=1');
  await page.getByLabel('Poids', { exact: true }).fill('82,4');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByText('82,4 kg')).toBeVisible();
  await expect.poll(async () => (await serverItems(page, 'body_measurements')).length, { timeout: 15_000 }).toBe(1);

  // ---- Séance, saisie série par série ----
  await page.goto('/entrainement');
  await page.getByRole('button', { name: 'Démarrer' }).first().click();
  const startSheet = page.getByRole('dialog', { name: 'Démarrer une séance' });
  await startSheet.getByLabel('Nom').fill('Haut du corps A');
  await startSheet.getByRole('button', { name: 'Démarrer' }).click();
  await expect(page.getByRole('heading', { name: 'Haut du corps A' })).toBeVisible();

  await page.getByRole('button', { name: 'Ajouter un exercice' }).click();
  await page.getByRole('searchbox', { name: 'Rechercher un exercice' }).fill('developpe couche');
  await page.getByRole('button', { name: 'Développé couché Pectoraux · Barre', exact: true }).click();
  await page.getByLabel('Série 1 : kg').fill('60');
  await page.getByLabel('Série 1 : Reps').fill('8');
  await page.getByRole('button', { name: 'Valider la série 1' }).click();
  await expect(page.getByRole('timer', { name: 'Temps de repos' })).toBeVisible();
  await expect.poll(async () => (await serverItems(page, 'workout_sets')).filter((s) => s.completed).length, { timeout: 15_000 }).toBe(1);
  await expect(syncPill(page)).toContainText('Synchronisé', { timeout: 15_000 });
  const workoutUrl = page.url();

  // ---- Coupure réseau : l'app doit se recharger et continuer de fonctionner via le service worker ----
  await ensureServiceWorker(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Haut du corps A' })).toBeVisible();
  await expect(syncPill(page)).toContainText('Hors ligne');

  await page.getByRole('button', { name: 'Série', exact: true }).click();
  // La nouvelle série reprend les valeurs précédentes ; on ajuste les répétitions et on la valide.
  await expect(page.getByLabel('Série 2 : kg')).toHaveValue('60');
  await page.getByLabel('Série 2 : Reps').fill('7');
  await page.getByRole('button', { name: 'Valider la série 2' }).click();
  await page.getByRole('button', { name: 'Terminer la séance' }).click();
  const finish = page.getByRole('dialog', { name: 'Terminer la séance' });
  await finish.getByLabel('Durée').fill('55');
  await finish.getByRole('button', { name: 'Terminer' }).click();
  await expect(page.getByText('Séance enregistrée.')).toBeVisible();
  await expect(syncPill(page)).toContainText(/Hors ligne · \d+ en attente/);

  // Les autres écrans (code chargé à la demande) s'ouvrent aussi hors ligne, avec les données déjà sur l'appareil.
  await page.getByRole('link', { name: 'Accueil' }).click();
  await expect(page.getByRole('heading', { name: 'Bonjour, Alex' })).toBeVisible();
  await expect(page.getByText('Séances muscu')).toBeVisible();

  await context.setOffline(false);
  // ---- Retour en ligne : l'outbox est poussée automatiquement ----
  await expect.poll(async () => (await serverItems(page, 'workout_sets')).length, { timeout: 20_000 }).toBe(2);
  await expect(syncPill(page)).toContainText('Synchronisé', { timeout: 20_000 });

  const sets = await page.request.get('/api/v1/workout_sets');
  expect(sets.ok()).toBeTruthy();
  const items = (await sets.json()).items as Array<{ reps: number; weightKg: number; completed: boolean }>;
  expect(items.map((s) => s.reps).sort()).toEqual([7, 8]);
  expect(items.every((s) => s.weightKg === 60 && s.completed)).toBe(true);
  const workouts = (await (await page.request.get('/api/v1/workouts')).json()).items;
  expect(workouts).toHaveLength(1);
  expect(workouts[0]).toMatchObject({ name: 'Haut du corps A', status: 'completed', durationMin: 55 });

  // ---- Second appareil : se connecte et reçoit tout ----
  const other = await browser.newContext({ baseURL, locale: 'fr-FR', timezoneId: 'Europe/Paris' });
  const page2 = await other.newPage();
  await page2.goto('/connexion');
  await page2.getByLabel('Adresse e-mail').fill(email);
  await page2.getByLabel(/^Mot de passe/).fill(password);
  await page2.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page2.getByRole('heading', { name: 'Bonjour, Alex' })).toBeVisible();
  await page2.goto(workoutUrl.replace(/^https?:\/\/[^/]+/, ''));
  await expect(page2.getByRole('heading', { name: 'Haut du corps A' })).toBeVisible();
  await expect(page2.getByLabel('Série 2 : Reps')).toHaveValue('7');
  await other.close();
});

test('conflit entre deux appareils : rien n’est écrasé sans choix de l’utilisateur', async ({ page, browser, baseURL }) => {
  const email = uniqueEmail();
  await register(page, email);
  await page.goto('/corps?nouveau=1');
  await page.getByLabel('Poids', { exact: true }).fill('80');
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect.poll(async () => (await serverItems(page, 'body_measurements')).length, { timeout: 15_000 }).toBe(1);

  // L'appareil B modifie la même pesée via l'API pendant que l'appareil A est hors ligne et la modifie aussi.
  const other = await browser.newContext({ baseURL });
  const api = other.request;
  await api.post('/api/auth/login', { data: { email, password }, headers: { 'X-Requested-With': 'korvyxa' } });
  const [row] = (await (await api.get('/api/v1/body_measurements')).json()).items;

  await page.context().setOffline(true);
  await page.getByRole('button', { name: /80 kg$/ }).click();
  await page.getByLabel('Poids', { exact: true }).fill('79,5');
  await page.getByRole('button', { name: 'Enregistrer' }).click();

  const put = await api.put(`/api/v1/body_measurements/${row.id}`, {
    data: { data: { date: row.date, weightKg: 81 }, baseVersion: row.version },
    headers: { 'X-Requested-With': 'korvyxa' },
  });
  expect(put.ok()).toBeTruthy();

  await page.context().setOffline(false);
  await expect(page.getByText(/modification à vérifier/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: 'Résoudre' }).click();
  await expect(page.getByText('weightKg : 79.5')).toBeVisible();
  await expect(page.getByText('weightKg : 81')).toBeVisible();
  await page.getByRole('button', { name: 'Garder cet appareil' }).click();
  await expect(syncPill(page)).toContainText('Synchronisé', { timeout: 15_000 });

  const after = (await (await api.get(`/api/v1/body_measurements/${row.id}`)).json()) as { weightKg: number; version: number };
  expect(after.weightKg).toBe(79.5);
  expect(after.version).toBe(3);
  await other.close();
});

test('export des données et suppression du compte', async ({ page }) => {
  const email = uniqueEmail();
  await register(page, email);
  await page.goto('/donnees');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Sauvegarde JSON complète' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^korvyxa-sauvegarde-\d{4}-\d{2}-\d{2}\.json$/);

  await page.goto('/reglages');
  await page.getByRole('button', { name: /Supprimer mon compte/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Supprimer le compte' });
  await sheet.getByLabel(/^Mot de passe/).fill(password);
  await sheet.getByRole('button', { name: 'Supprimer définitivement' }).click();
  await expect(page).toHaveURL(/\/connexion$/);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);

  // Le compte n'existe plus.
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByLabel(/^Mot de passe/).fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByText('E-mail ou mot de passe incorrect.')).toBeVisible();
});

test('manifest et service worker installables', async ({ page }) => {
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'KORVYXA — Suivi sportif', display: 'standalone', start_url: '/' });
  expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) expect((await page.request.get(`/${icon.src}`)).ok()).toBeTruthy();
  await page.goto('/connexion');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => Boolean(r.active)))).toBe(true);
});
