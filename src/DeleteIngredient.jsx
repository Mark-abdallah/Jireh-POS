import { useEffect, useState } from 'react';
import { Modal, call, useUi } from './ui';

// قبل المسح بنعرض الخامة داخلة في إيه، علشان محدش يمسح لبن من 50 وصفة وهو مش واخد باله
export default function DeleteIngredient({ id, onClose, onDone }) {
  const { run, toast } = useUi();
  const [use, setUse] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { run(async () => setUse(await call('ingredientUse', { id }))); }, [id]);
  if (!use) return null;
  const list = (title, names) => names.length > 0 && <div><p><b>{title}</b> <span>({names.length})</span></p><p className="use-list">{names.join('، ')}</p></div>;
  const used = use.products.length > 0 || use.preps.length > 0;
  return (
    <Modal title="مسح خامة" onClose={onClose}>
      <p><b>{use.name}</b></p>
      {list('هتتشال من وصفات المنتجات دي', use.products)}
      {list('هتتشال من التحضيرات دي', use.preps)}
      {use.isPrep && <p>الخامة دي ليها تحضير، وهيتمسح معاها.</p>}
      {use.baseMilk && <p className="error">ده اللبن الأساسي. لو اتمسح، اختيار نوع اللبن هيختفي من كل المشروبات.</p>}
      {use.stock > 0 && <p>لسه ليها رصيد في المخزن، وهيختفي معاها.</p>}
      {use.history && <p className="muted-line">المبيعات والمشتريات القديمة بتفضل زي ما هي في التقارير.</p>}
      <div className="row">
        <button className="danger" disabled={busy} onClick={() => run(async () => {
          setBusy(true);
          try { await call('deleteIngredient', { id, seen: use.products.length + use.preps.length }); toast('اتمسحت'); onDone(); } finally { setBusy(false); }
        })}>{used ? 'شيلها من الوصفات وامسحها' : 'امسحها'}</button>
        <button onClick={onClose}>رجوع</button>
      </div>
    </Modal>
  );
}
