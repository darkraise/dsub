import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseSync } from 'vite'

test('application controls use Darkraise components and in-app prompts', () => {
  const rawControls = new Set([
    'button',
    'input',
    'select',
    'option',
    'textarea',
    'progress',
    'dialog',
    'details',
    'summary',
    'fieldset',
    'label',
    'kbd',
  ])
  const nativePickers = new Set([
    'file',
    'date',
    'time',
    'datetime-local',
    'week',
    'month',
    'color',
    'range',
    'radio',
    'checkbox',
    'number',
  ])
  const violations = []
  for (const path of readdirSync('src', { recursive: true }).filter((file) => file.endsWith('.tsx'))) {
    const code = readFileSync(join('src', path), 'utf8')
    const { program, errors } = parseSync(path, code)
    assert.deepEqual(errors, [], path)
    const text = (node) => code.slice(node.start, node.end)
    function flag(node) {
      const line = code.slice(0, node.start).split('\n').length
      violations.push(path + ':' + line + ' ' + text(node).slice(0, 55))
    }
    function inspect(node) {
      if (node.type === 'JSXOpeningElement') {
        const tag = text(node.name)
        if (rawControls.has(tag)) flag(node)
        for (const prop of node.attributes) {
          if (prop.type !== 'JSXAttribute') continue
          const name = text(prop.name)
          if (tag === 'Input' && name === 'type' && nativePickers.has(prop.value?.value)) flag(prop)
          if (/^[a-z]/.test(tag) && name === 'title') flag(prop)
        }
      }
      if (
        node.type === 'CallExpression' &&
        /^(window|globalThis)\.(confirm|alert|prompt)$/.test(text(node.callee))
      )
        flag(node)
      for (const [key, value] of Object.entries(node)) {
        if (key === 'parent') continue
        for (const child of Array.isArray(value) ? value : [value])
          if (child && typeof child.type === 'string') inspect(child)
      }
    }
    inspect(program)
  }
  assert.deepEqual(violations, [])
})
