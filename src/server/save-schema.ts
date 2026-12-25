import { SOURCE_FIELDS } from '../shared/sources.ts';

const uuid = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
const label = { type: 'string', maxLength: 200, pattern: '\\S' };
const photo = 'api/photos/[0-9a-f-]{36}';
const cents = { type: 'integer', minimum: 0, maximum: 100_000_000 };

/** Shape of SaveRequest. Unknown fields are removed by Fastify. */
export const saveSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['opId', 'productId', 'observedAt'],
  dependencies: { product: ['groupName'], groupName: ['product'] },
  properties: {
    opId: uuid,
    productId: uuid,
    observedAt: { type: 'string', maxLength: 40 },
    groupName: label,
    product: {
      type: 'object',
      additionalProperties: false,
      required: ['name', 'brand', 'imageUrl', 'baseUnit', 'packageQty', 'packCount', 'soldByWeight', 'tags', 'barcodes', 'editedFields'],
      properties: {
        name: label,
        brand: { type: 'string', nullable: true, maxLength: 200 },
        imageUrl: { type: 'string', nullable: true, maxLength: 1000, pattern: `^(https://|${photo}$)` },
        baseUnit: { type: 'string', enum: ['g', 'ml', 'un'] },
        packageQty: { type: 'number', exclusiveMinimum: 0, maximum: 1_000_000 },
        packCount: { type: 'integer', minimum: 1, maximum: 1000 },
        soldByWeight: { type: 'boolean' },
        tags: { type: 'array', maxItems: 40, items: { type: 'string', maxLength: 100 } },
        barcodes: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 32 } },
        claimedBarcodes: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 32 } },
        editedFields: { type: 'array', maxItems: 20, items: { type: 'string', maxLength: 40 } },
      },
    },
    price: {
      type: 'object',
      additionalProperties: false,
      required: ['regular', 'requiresLoyalty', 'deposit'],
      properties: {
        storeId: { type: 'string', maxLength: 40 },
        newStore: { ...label, maxLength: 60 },
        regular: { ...cents, minimum: 1 },
        promo: cents,
        promoLabel: { type: 'string', maxLength: 200 },
        promoEndsAt: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        requiresLoyalty: { type: 'boolean' },
        deposit: cents,
      },
    },
    feedback: {
      type: 'object',
      additionalProperties: false,
      required: ['rating'],
      properties: {
        rating: { type: 'number', minimum: 0, maximum: 5 },
        note: { type: 'string', maxLength: 1000 },
      },
    },
  },
};

/** A group as a person registers it. The id is chosen by the page, so sending it again changes nothing. */
export const groupSchema = {
  params: { type: 'object', properties: { id: uuid } },
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'description', 'imageUrl'],
    properties: {
      name: label,
      description: { type: 'string', nullable: true, maxLength: 1000 },
      imageUrl: { type: 'string', nullable: true, pattern: `^${photo}$` },
    },
  },
};

const path = { type: 'string', maxLength: 300 };
const sourceConfig = {
  type: 'object',
  additionalProperties: false,
  required: ['url', 'headerName', 'headerValue', 'fields', 'secondsBetween'],
  properties: {
    url: { type: 'string', maxLength: 1000 },
    headerName: { type: 'string', maxLength: 100, pattern: '^[A-Za-z0-9-]*$' },
    headerValue: { type: 'string', maxLength: 500, pattern: '^[ -~]*$' },
    fields: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(SOURCE_FIELDS.map((field) => [field, path])),
    },
    secondsBetween: { type: 'number', minimum: 0, maximum: 3600 },
  },
};
const sourceKey = { type: 'string', maxLength: 500, pattern: '^[!-~]*$' };

export const sourceSchema = {
  params: { type: 'object', properties: { id: uuid } },
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'needsConfirmation', 'config'],
    properties: { name: { ...label, maxLength: 60 }, needsConfirmation: { type: 'boolean' }, config: sourceConfig, key: sourceKey },
  },
};

export const sourceTestSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['id', 'barcode', 'config'],
    properties: { id: uuid, barcode: { type: 'string', maxLength: 32 }, config: sourceConfig, key: sourceKey },
  },
};

export const sourceChangeSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: { isActive: { type: 'boolean' }, needsConfirmation: { type: 'boolean' }, name: { ...label, maxLength: 60 } },
  },
};

export const friendSchema = {
  params: { type: 'object', properties: { id: uuid } },
  body: {
    type: 'object',
    additionalProperties: false,
    required: ['name', 'code'],
    properties: { name: { ...label, maxLength: 60 }, code: { type: 'string', maxLength: 500 } },
  },
};

export const friendChangeSchema = {
  body: {
    type: 'object',
    additionalProperties: false,
    properties: { isVerified: { type: 'boolean' }, showPrices: { type: 'boolean' } },
  },
};

/** Shape of ListRequest. */
export const listSchema = {
  type: 'object',
  required: ['opId', 'ageMs', 'op'],
  properties: {
    opId: uuid,
    ageMs: { type: 'number', minimum: 0, maximum: 365 * 24 * 60 * 60 * 1000 },
    op: {
      type: 'object',
      required: ['type'],
      properties: {
        type: { type: 'string', enum: ['add', 'check', 'uncheck', 'remove', 'clear'] },
        name: label,
        names: { type: 'array', maxItems: 500, items: label },
      },
      if: { properties: { type: { const: 'clear' } } },
      then: { required: ['names'] },
      else: { required: ['name'] },
    },
  },
};
