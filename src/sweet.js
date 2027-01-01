// درجات وأنواع التحلية اللي بتظهر لكل مشروب: القهوة التركي ليها نظام لوحدها. نسخة الكافيه القديمة مبتبعتش turkish
export const levelsOf = (p, menu) => (p.sweet?.kind === 'turkish' && menu.turkish?.length ? menu.turkish : menu.levels) || [];
export const sweetsOf = (p, menu) => menu.sweeteners.filter((s) => s.name !== p.sweet?.name && (!p.sweet?.types || p.sweet.types.includes(s.id)));
