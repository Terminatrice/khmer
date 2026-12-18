// Chaque exercice de chaque bloc s'affiche, se corrige et se note sur l'écran
// « Réviser ». Bug d'origine (17/12/2026) : les exercices « sens » et
// « production » des paliers n'ont pas de liste de choix, et l'écran plantait.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { ouvrirApp } = require("../../../kit-apps/lib/harnais");

let app, exercices;
before(async () => {
  app = await ouvrirApp(__dirname + "/..");
  exercices = await app.page.evaluate(() => EMBED_BLOCS.flatMap(b => b.exercices.map((ex, i) => {
    const m = MOTS.get(ex.mot);
    return { bloc: b.id, i, type: ex.type, question: ex.question, options: ex.options,
      reponse: ex.reponse, explication: ex.explication, kh: m && m.kh, fr: m && m.fr };
  })));
});
after(async () => { if (app) await app.fermer(); });

/* Met le bloc en cours avec ce seul exercice à faire : l'écran est rendu par le
   chemin normal de l'app, comme un jour de révision. `vu` dit quand le mot visé
   par l'exercice a été découvert : « avant » (défaut), « aujourdhui » ou « jamais ». */
async function presenter(x, vu = "avant") {
  await app.page.evaluate(({ bloc, i, vu }) => {
    const b = EMBED_BLOCS.find(v => v.id === bloc);
    const plusTard = () => ({ n: 1, gap: 9, du: "9999-01-01", best: 0 });
    S.choisi = bloc; S.lecons = { [bloc]: AUJ() }; S.blocs = {}; S.mots = {}; S.vus = {};
    S.neufs = NOUVEAUX_PAR_JOUR;   // plus de mot neuf aujourd'hui
    b.mots.forEach(id => { S.vus[id] = "2026-01-01"; S.mots[id] = plusTard(); });
    b.exercices.forEach((e, j) => { if (j !== i) S.mots[bloc + ":ex" + j] = plusTard(); });
    const mot = b.exercices[i].mot;
    if (vu === "aujourdhui") S.vus[mot] = AUJ();
    if (vu === "jamais") delete S.vus[mot];
    go("rev");
  }, { ...x, vu });
}
const ecran = () => app.page.locator("#p-rev").innerText();
const note = x => app.page.evaluate(cle => S.mots[cle], `${x.bloc}:ex${x.i}`);
const bouton = nom => app.page.getByRole("button", { name: nom, exact: true }).click({ timeout: 3000 });

test("chaque exercice de chaque bloc s'affiche, se corrige et se note", async () => {
  assert.deepEqual([...new Set(exercices.map(x => x.type))].sort(), ["choix", "position", "production", "sens"]);
  for (const x of exercices) {
    const nom = `${x.bloc} exercice ${x.i + 1} (${x.type})`;
    await presenter(x);
    assert.deepEqual(app.erreurs, [], nom);
    if (x.options) {
      assert.ok((await ecran()).includes(x.question), nom + " : question absente");
      assert.equal(await app.page.locator("#opts button").count(), x.options.length, nom);
      await app.page.locator("#opts button").nth(x.reponse).click({ timeout: 3000 });
      await bouton("Suivant");
    } else {
      /* sens : on voit le khmer et on devine le français ; production : l'inverse. */
      const [montre, cache] = x.type === "sens" ? [x.kh, x.fr] : [x.fr, x.kh];
      const avant = await ecran();
      assert.ok(avant.includes(montre), nom + " : question absente");
      assert.ok(!avant.includes(cache), nom + " : réponse visible avant de la demander");
      assert.ok(avant.includes(x.explication), nom + " : consigne absente");
      await bouton("Voir la réponse");
      assert.ok((await ecran()).includes(cache), nom + " : réponse absente");
      await bouton("Je savais");
    }
    assert.equal((await note(x))?.n, 1, nom + " : réponse non enregistrée");
    assert.ok((await ecran()).includes("C'est fait pour aujourd'hui"), nom + " : l'écran n'avance pas");
    assert.deepEqual(app.erreurs, [], nom);
  }
});

test("« À revoir » sur un exercice de palier le replanifie au lendemain", async () => {
  const x = exercices.find(e => e.type === "production");
  await presenter(x);
  await bouton("Voir la réponse");
  await bouton("À revoir");
  const e = await note(x);
  assert.deepEqual([e.n, e.gap], [0, 1]);
  assert.deepEqual(app.erreurs, []);
});

/* « On n'interroge jamais sur ce qui n'a pas d'abord été montré » : comme une
   carte de révision, l'exercice attend le lendemain de la découverte du mot. */
test("un exercice de palier n'interroge pas un mot jamais vu ou découvert le jour même", async () => {
  for (const x of exercices.filter(e => !e.options)) {
    for (const vu of ["jamais", "aujourdhui"]) {
      await presenter(x, vu);
      const nom = `${x.bloc} exercice ${x.i + 1}, mot ${vu}`;
      assert.equal(await app.page.getByRole("button", { name: "Voir la réponse" }).count(), 0, nom);
      assert.ok((await ecran()).includes("C'est fait pour aujourd'hui"), nom);
    }
  }
  assert.deepEqual(app.erreurs, []);
});
