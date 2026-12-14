export async function choose(page, label, optionLabel) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  const list = page.getByRole('listbox')
  await list.getByRole('option', { name: optionLabel, exact: true }).click()
  await list.waitFor({ state: 'hidden' })
}

export async function date(page, label, iso) {
  const field = page.getByRole('textbox', { name: label, exact: true })
  await field.fill(iso)
  await field.blur()
}
