const amountFields = ['importoNetto', 'iva22', 'iva40', 'iva60', 'minivoltura'] as const;
type AmountField = (typeof amountFields)[number];

function parseCents(value: string): bigint | null {
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole || '0') * BigInt(100) + BigInt(fraction.padEnd(2, '0'));
}

function formatCents(value: bigint) {
  return `${value / BigInt(100)}.${(value % BigInt(100)).toString().padStart(2, '0')}`;
}

export function calculatePurchaseTotals(values: Partial<Record<AmountField, string>>) {
  const amounts: Partial<Record<AmountField, bigint>> = {};
  const invalidFields: AmountField[] = [];

  for (const field of amountFields) {
    const raw = values[field]?.trim() || '';
    if (!raw) continue;
    const amount = parseCents(raw);
    if (amount === null) invalidFields.push(field);
    else amounts[field] = amount;
  }

  if (invalidFields.length) return { totaleCliente: '', costoHub: '', invalidFields };

  const zero = BigInt(0);
  const saleFields = ['importoNetto', 'iva22', 'iva40', 'iva60'] as const;
  const saleAmount = saleFields.reduce((total, field) => total + (amounts[field] ?? zero), zero);
  const hasSaleAmount = saleFields.some(field => amounts[field] !== undefined);
  const hasHubAmount = hasSaleAmount || amounts.minivoltura !== undefined;

  return {
    totaleCliente: hasSaleAmount ? formatCents(saleAmount) : '',
    costoHub: hasHubAmount ? formatCents(saleAmount + (amounts.minivoltura ?? zero)) : '',
    invalidFields,
  };
}
