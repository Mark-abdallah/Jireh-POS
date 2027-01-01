// درجات وأنواع التحلية اللي بتظهر لكل مشروب: القهوة التركي ليها نظام لوحدها. نسخة الكافيه القديمة مبتبعتش turkish
// والوصفة اللي محدد فيها درجاتها بتبعتها مع المنتج
export const levelsOf = (p, menu) => p.sweet?.levels || (p.sweet?.kind === 'turkish' && menu.turkish?.length ? menu.turkish : menu.levels) || [];
export const sweetsOf = (p, menu) => menu.sweeteners.filter((s) => s.name !== p.sweet?.name && (!p.sweet?.types || p.sweet.types.includes(s.id)));
// الدرجة اللي المشروب بيبدأ بيها: اللي وصفته من غير تحلية بيبدأ سادة، والباقي بالأساسية
export const startLevel = (p, list) => (p.sweet?.added && list.find((l) => l.none)) || list.find((l) => l.base) || list[0];
