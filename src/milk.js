// أنواع اللبن اللي العميل يختار منها في المنتج ده. الأول (id فاضي) هو اللي المشروب بينزل بيه
// product.milk موجودة بس في الوصفة اللي متحدد فيها أنواعها، والباقي بيمشي على الأنواع العامة
export const milksOf = (product, menu) => (!product.hasMilk ? [] : product.milk
  ? [{ ...product.milk, id: null }, ...product.milk.others]
  : [{ id: null, name: menu.baseMilk?.name || 'كامل الدسم', nameEn: menu.baseMilk ? menu.baseMilk.nameEn : 'Full-fat' }, ...menu.milks]);
