import { describe, expect, it } from 'vitest'
import { isRootCodeQualityPath } from './check-changed-code-quality.mjs'

describe('standalone package code quality', () => {
  it('leaves Cloud and standalone plugins to their own quality checks', () => {
    expect(isRootCodeQualityPath('cloud/apps/relay/src/index.ts')).toBe(false)
    expect(isRootCodeQualityPath('phorca-plugins/pr-guide/comment-ui.jsx')).toBe(false)
    expect(isRootCodeQualityPath('src/main/index.ts')).toBe(true)
  })
})
