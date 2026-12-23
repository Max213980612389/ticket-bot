// Each row: English | Spanish | French | German | Portuguese.  {0} {1} are values kept as they are.
const rows = `
Opened By|Abierto por|Ouvert par|Geöffnet von|Aberto por
Category|Categoría|Catégorie|Kategorie|Categoria
Claimed By|Reclamado por|Pris en charge par|Übernommen von|Assumido por
Closed By|Cerrado por|Fermé par|Geschlossen von|Fechado por
Priority|Prioridad|Priorité|Priorität|Prioridade
Pinned|Fijado|Épinglé|Angeheftet|Fixado
Yes 📌|Sí 📌|Oui 📌|Ja 📌|Sim 📌
Unclaimed|Sin reclamar|Non attribué|Nicht übernommen|Não assumido
Low|Baja|Basse|Niedrig|Baixa
Normal|Normal|Normale|Normal|Normal
High|Alta|Haute|Hoch|Alta
Urgent|Urgente|Urgente|Dringend|Urgente
Claim Ticket|Reclamar ticket|Prendre en charge|Ticket übernehmen|Assumir ticket
Unclaim Ticket|Liberar ticket|Libérer le ticket|Ticket freigeben|Liberar ticket
Pin|Fijar|Épingler|Anheften|Fixar
Unpin|Desfijar|Désépingler|Lösen|Desafixar
Close Ticket|Cerrar ticket|Fermer le ticket|Ticket schließen|Fechar ticket
Cancel|Cancelar|Annuler|Abbrechen|Cancelar
Confirm Close & Save Transcript|Cerrar y guardar transcripción|Fermer et enregistrer|Schließen und Protokoll speichern|Fechar e salvar transcrição
Are you sure you want to close this ticket and archive its transcript?|¿Seguro que quieres cerrar este ticket y archivarlo?|Voulez-vous vraiment fermer et archiver ce ticket ?|Dieses Ticket wirklich schließen und archivieren?|Deseja mesmo fechar e arquivar este ticket?
Close cancelled.|Cierre cancelado.|Fermeture annulée.|Schließen abgebrochen.|Fechamento cancelado.
Closing ticket and generating transcript...|Cerrando el ticket y creando la transcripción...|Fermeture et création de la transcription...|Ticket wird geschlossen, Protokoll wird erstellt...|Fechando e gerando a transcrição...
Select a ticket category...|Elige una categoría...|Choisissez une catégorie...|Kategorie auswählen...|Escolha uma categoria...
Hello {0},|Hola {0}:|Bonjour {0},|Hallo {0},|Olá {0},
📝 Pre-Ticket Form Responses|📝 Respuestas del formulario|📝 Réponses au formulaire|📝 Formularantworten|📝 Respostas do formulário
Ticket **#{0}** created: {1}|Ticket **#{0}** creado: {1}|Ticket **#{0}** créé : {1}|Ticket **#{0}** erstellt: {1}|Ticket **#{0}** criado: {1}
You are blacklisted from creating tickets. Reason: {0}|No puedes crear tickets. Motivo: {0}|Vous ne pouvez pas créer de tickets. Raison : {0}|Du darfst keine Tickets erstellen. Grund: {0}|Você não pode criar tickets. Motivo: {0}
You already have {0} open ticket(s): {1}|Ya tienes {0} ticket(s) abiertos: {1}|Vous avez déjà {0} ticket(s) ouverts : {1}|Du hast bereits {0} offene Tickets: {1}|Você já tem {0} ticket(s) abertos: {1}
The server has reached the global limit of {0} open tickets. Please wait for a ticket to close.|El servidor alcanzó el límite de {0} tickets abiertos. Espera a que se cierre uno.|Le serveur a atteint la limite de {0} tickets ouverts. Veuillez patienter.|Das Limit von {0} offenen Tickets ist erreicht. Bitte warte.|O servidor atingiu o limite de {0} tickets abertos. Aguarde.
Only support staff or admins can close tickets.|Solo el personal puede cerrar tickets.|Seul le personel peut fermer les tickets.|Nur das Team kann Tickets schließen.|Somente a equipe pode fechar tickets.
Only support staff or admins can claim tickets.|Solo el personal puede reclamar tickets.|Seul le personnel peut prendre un ticket.|Nur das Team kann Tickets übernehmen.|Somente a equipe pode assumir tickets.
Already claimed by {0}.|Ya reclamado por {0}.|Déjà pris en charge par {0}.|Bereits von {0} übernommen.|Já assumido por {0}.
{0} claimed this ticket|{0} reclamó este ticket|{0} a pris ce ticket en charge|{0} hat das Ticket übernommen|{0} assumiu este ticket
{0} unclaimed this ticket|{0} liberó este ticket|{0} a libéré ce ticket|{0} hat das Ticket freigegeben|{0} liberou este ticket
**Ticket closed.** Transcript saved — deleting this channel in {0} second(s)...|**Ticket cerrado.** Transcripción guardada; el canal se borrará en {0} s...|**Ticket fermé.** Transcription enregistrée ; suppression dans {0} s...|**Ticket geschlossen.** Protokoll gespeichert, Kanal wird in {0} s gelöscht...|**Ticket fechado.** Transcrição salva; o canal será apagado em {0} s...
Ticket #{0} Closed|Ticket #{0} cerrado|Ticket #{0} fermé|Ticket #{0} geschlossen|Ticket #{0} fechado
Messages Logged|Mensajes guardados|Messages enregistrés|Gespeicherte Nachrichten|Mensagens salvas
🌐 HTML Transcript Link|🌐 Enlace a la transcripción|🌐 Lien de la transcription|🌐 Link zum Protokoll|🌐 Link da transcrição
🔑 6-Digit Passcode|🔑 Código de 6 dígitos|🔑 Code à 6 chiffres|🔑 6-stelliger Code|🔑 Código de 6 dígitos`.trim().split('\n').map(r => r.split('|'));

const table = rows.map(r => ({ r, re: new RegExp('^' + r[0].replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.+?)') + '$') }));
const langs = { es: 1, fr: 2, de: 3, pt: 4 };
const keys = new Set(['content', 'title', 'description', 'name', 'value', 'label', 'placeholder']);

function line(text, i) {
  const [, icon = '', body] = text.match(/^((?:❌|✅|🔒|✋|↩️|📕) )?(.*)$/);
  for (const { r, re } of table) {
    const m = body.match(re);
    if (m) return icon + r[i].replace(/\{(\d)\}/g, (_, n) => m[+n + 1]);
  }
  return text;
}

function walk(node, i) {
  if (Array.isArray(node)) return node.map(n => walk(n, i));
  if (!node || Object.getPrototypeOf(node) !== Object.prototype) return node;
  return Object.fromEntries(Object.entries(node).map(([k, v]) =>
    [k, typeof v === 'string' && keys.has(k) ? v.split('\n').map(l => line(l, i)).join('\n') : walk(v, i)]));
}

module.exports = (client, getConfig) => {
  const request = client.rest.request.bind(client.rest);
  client.rest.request = options => {
    const i = langs[getConfig().language];
    return request(i && options.body ? { ...options, body: walk(options.body, i) } : options);
  };
};