/** Billing Console reads for deployments without a published Billing OpenAPI, and the capability roster. */

import type { OpenApiDocument } from './catalog.ts'
import { billingReadPaths } from './business-routes.ts'

/** The Console capability groups the settings page lists, in display order. */
export const components = ['apps', 'installer', 'cloud', 'iam', 'moha', 'airouter', 'batch', 'alerting', 'billing'] as const

/**
 * A minimal OpenAPI 3 document exposing the Billing Console reads.
 *
 * The gateway may publish Billing only as a separate document, or not at all.
 * This supplement keeps the reads reachable through the same catalogue and
 * request validation as a published document.
 */
export const billingSupplement: OpenApiDocument = {
  openapi: '3.1.0',
  paths: Object.fromEntries(billingReadPaths.map((template) => {
    const path = template.replace('{tenant}', '{organization}')
    return [path, {
      get: {
        summary: `Billing GET ${path}`,
        parameters: [...path.matchAll(/\{([^{}]+)\}/g)].map(match => ({
          in: 'path',
          name: match[1] ?? '',
          required: true,
          schema: { type: 'string' },
        })),
        responses: { 200: { description: 'Response defined by Billing' } },
      },
    }]
  })),
}
