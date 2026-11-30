function validateCreateOrderWithItems(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object') errors.push('Некоректний запит.');
  const order_number = payload && payload.order_number;
  const supplier_id = payload && payload.supplier_id;
  const items = payload && payload.items;

  if (!order_number || !String(order_number).trim()) errors.push('Номер накладної обов’язковий.');
  if (!supplier_id || !Number.isFinite(Number(supplier_id))) errors.push('Постачальник обов’язковий.');
  if (!Array.isArray(items) || items.length === 0) errors.push('Потрібна хоча б одна позиція.');

  (items || []).forEach((it, idx) => {
    if (!it || !it.product_id || !it.location_id) errors.push(`Позиція ${idx + 1}: товар і комірка обов’язкові.`);
    if (!Number.isFinite(Number(it && it.quantity)) || Number(it.quantity) <= 0) errors.push(`Позиція ${idx + 1}: кількість має бути > 0.`);
    if (!Number.isFinite(Number(it && it.unit_price)) || Number(it.unit_price) < 0) errors.push(`Позиція ${idx + 1}: ціна має бути >= 0.`);
    if (it && it.quantity != null && !Number.isInteger(Number(it.quantity))) errors.push(`Позиція ${idx + 1}: кількість має бути цілим числом.`);
  });

  if (errors.length) {
    const err = new Error(errors.join(' '));
    err.status = 400;
    throw err;
  }
  return {
    order_number: String(order_number).trim(),
    supplier_id: Number(supplier_id),
    items: items.map((it) => ({
      product_id: Number(it.product_id),
      location_id: Number(it.location_id),
      quantity: Number(it.quantity),
      unit_price: Number(it.unit_price),
      batch_number: it.batch_number || 'BATCH',
      expiry_date: it.expiry_date || null,
    })),
  };
}

module.exports = { validateCreateOrderWithItems };