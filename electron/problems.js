// سجل المشاكل: أي وقفة أو وقوع بيتكتب لوحده (امتى وليه)، علشان السبب يبقى معروف من غير تخمين
const fs = require('node:fs');

module.exports = (file, max = 200000) => {
  const write = (kind, details = '') => {
    try {
      if (fs.existsSync(file) && fs.statSync(file).size > max) fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(-max / 2));
      fs.appendFileSync(file, `${new Date().toLocaleString('sv-SE')} | ${kind} | ${String(details).replace(/\s+/g, ' ').slice(0, 300)}\n`);
    } catch (e) { console.error(e); }
  };
  // البرنامج نفسه اتأخر عن الدقة بتاعته. أكتر من دقيقتين = الجهاز كان نايم
  const watch = (every = 1000, limit = 2000) => {
    let last = Date.now();
    const timer = setInterval(() => {
      const late = Date.now() - last - every;
      last = Date.now();
      if (late > limit && late < 120000) write('البرنامج وقف', `${Math.round(late / 100) / 10} ثانية`);
    }, every);
    timer.unref?.();
    return () => clearInterval(timer);
  };
  return { write, watch };
};
