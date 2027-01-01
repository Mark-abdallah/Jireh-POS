import { useState } from 'react';
import { Field, Modal, call, simple, useUi } from './ui';
import { UNITS } from './UnitChange';

// إضافة خامة: من شاشة المخزن ومن شاشة الوصفات
export default function NewIngredient({ onClose, onDone }) {
  const { run, toast } = useUi();
  const [edit, setEdit] = useState({ name: '', unit: 'جرام', unitCost: '', stock: '' });
  const set = (key) => (e) => setEdit({ ...edit, [key]: e.target.value });
  return (
    <Modal title="خامة جديدة" onClose={onClose}>
      <Field label="الاسم" value={simple(edit.name)} onChange={set('name')} />
      <label className="field"><span>الوحدة</span>
        <select value={edit.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select>
      </label>
      <Field label="سعر الوحدة" type="number" min="0" step="any" value={edit.unitCost} onChange={set('unitCost')} />
      <Field label="الرصيد الموجود دلوقتي" type="number" min="0" step="any" value={edit.stock} onChange={set('stock')} />
      <button className="primary" disabled={!edit.name.trim()} onClick={() => run(async () => { await call('addIngredient', edit); toast('اتضافت'); onDone(edit.name.trim()); })}>حفظ</button>
    </Modal>
  );
}
