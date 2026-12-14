import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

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
    const source = ts.createSourceFile(
      path,
      readFileSync(join('src', path), 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    )
    function flag(node) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart())
      violations.push(path + ':' + (line + 1) + ' ' + node.getText().slice(0, 55))
    }
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText()
        if (rawControls.has(tag)) flag(node)
        for (const prop of node.attributes.properties) {
          if (!ts.isJsxAttribute(prop)) continue
          if (tag === 'Input' && prop.name.getText() === 'type' && nativePickers.has(prop.initializer?.text))
            flag(prop)
          if (/^[a-z]/.test(tag) && prop.name.getText() === 'title') flag(prop)
        }
      }
      if (
        ts.isCallExpression(node) &&
        /^(window|globalThis)\.(confirm|alert|prompt)$/.test(node.expression.getText())
      )
        flag(node)
      ts.forEachChild(node, inspect)
    }
    inspect(source)
  }
  assert.deepEqual(violations, [])
})
