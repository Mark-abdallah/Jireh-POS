const $ = (id) => document.getElementById(id);
const say = (text, bad) => { $('out').textContent = text; $('out').className = bad ? 'bad' : 'ok'; };
async function load() {
  const { data } = await window.codes.do('issued');
  $('list').replaceChildren(...(data || []).map((r) => {
    const row = document.createElement('tr');
    for (const [text, cls] of [[r.issued], [r.shop], [r.machine, 'code'], [r.expires || 'دايم']]) {
      const cell = document.createElement('td');
      cell.textContent = text;
      if (cls) cell.className = cls;
      row.append(cell);
    }
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'نسخ الكود';
    copy.onclick = async () => { await window.codes.do('copy', { text: r.key }); say(`اتنسخ كود ${r.shop} — ابعته للعميل`); };
    const last = document.createElement('td');
    last.append(copy);
    row.append(last);
    return row;
  }));
}
$('form').onsubmit = async (e) => {
  e.preventDefault();
  const { data, error } = await window.codes.do('issue', { shop: $('shop').value, machine: $('machine').value, expires: $('expires').value });
  if (error) return say(error, true);
  say(`✔ الكود اتعمل واتنسخ — الصقه في رسالة للعميل (${data.shop}، ${data.expires ? `لحد ${data.expires}` : 'دايم'})`);
  $('machine').value = '';
  load();
};
load();
