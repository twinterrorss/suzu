export const invoiceKey = (userId: string | undefined, demo: boolean) => ['invoices', demo ? 'demo' : userId ?? 'anonymous'] as const;
export const collectionKey = (name: string, userId: string | undefined, demo: boolean) => ['collection', name, demo ? 'demo' : userId ?? 'anonymous'] as const;
