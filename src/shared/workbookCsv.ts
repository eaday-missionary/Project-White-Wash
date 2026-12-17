type Column = { id: string; label: string }
type Row = { cells: Record<string, string> }

export const workbookCsvMaxBytes = 10 * 1024 * 1024

function csvColumns(columns: Column[]): Column[] {
  const fields = columns.flatMap((column) =>
    column.id === 'preferredDepartureRange'
      ? [
          { id: 'preferredDepartureStart', label: 'Preferred departure from' },
          { id: 'preferredDepartureEnd', label: 'Preferred departure until' }
        ]
      : [column]
  )
  if (new Set(fields.map((field) => field.label)).size !== fields.length)
    throw Error('Workbook column names must be unique before exporting or importing CSV files.')
  return fields
}

export function exportWorkbookCsv(columns: Column[], rows: Row[]): string {
  const fields = csvColumns(columns)
  const quote = (value: string): string =>
    /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
  const records = [
    fields.map((field) => field.label),
    ...rows.map((row) =>
      fields.map((field) =>
        field.id === 'title'
          ? row.cells.title || 'Elder'
          : field.id === 'training'
            ? String(row.cells.training === 'true')
            : (row.cells[field.id] ?? '')
      )
    )
  ]
  // Excel recognizes Korean text reliably when UTF-8 CSV files include a BOM.
  return '\uFEFF' + records.map((record) => record.map(quote).join(',')).join('\r\n') + '\r\n'
}

function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const rows: string[][] = []
  let row: string[] = [],
    cell = '',
    quoted = false,
    closed = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char !== '"') cell += char
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else {
        quoted = false
        closed = true
      }
    } else if (char === ',' || char === '\r' || char === '\n') {
      row.push(cell)
      cell = ''
      closed = false
      if (char !== ',') {
        rows.push(row)
        row = []
        if (char === '\r' && text[i + 1] === '\n') i++
      }
    } else if (closed) throw Error('Invalid CSV: unexpected text after a closing quote.')
    else if (char === '"') {
      if (cell) throw Error('Invalid CSV: quotes inside a field must be escaped.')
      quoted = true
    } else cell += char
  }
  if (quoted) throw Error('Invalid CSV: a quoted field is not closed.')
  if (cell || closed || row.length) rows.push([...row, cell])
  return rows
}

export function importWorkbookCsv(text: string, columns: Column[], allowedAreas: string[]): Row[] {
  if (new TextEncoder().encode(text).byteLength > workbookCsvMaxBytes)
    throw Error('Choose a CSV file smaller than 10 MB.')
  const fields = csvColumns(columns)
  const [header, ...records] = parseCsv(text)
  if (!header || header.length !== fields.length || fields.some((f, i) => header[i] !== f.label))
    throw Error(
      'CSV columns must exactly match the current workbook export, including column order and custom columns. Export this workbook to use as a template.'
    )
  return records.map((record, index) => {
    const line = `CSV row ${index + 2}`
    if (record.length !== fields.length) throw Error(`${line} has the wrong number of columns.`)
    const cells: Record<string, string> = {}
    fields.forEach((field, i) => {
      const value = field.id === 'training' ? record[i].toLowerCase() : record[i]
      if (value.length > 200000) throw Error(`${line}: a cell exceeds the workbook's text limit.`)
      if (field.id === 'title' && !['Elder', 'Sister'].includes(value))
        throw Error(line + ' requires Elder or Sister.')
      if (field.id === 'training' && value !== 'true' && value !== 'false')
        throw Error(`${line}: Training must be true or false.`)
      if (
        ['preferredDepartureStart', 'preferredDepartureEnd'].includes(field.id) &&
        value &&
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)
      )
        throw Error(`${line}: departure times must use HH:mm (24-hour time), or be blank.`)
      if (['currentArea', 'newArea'].includes(field.id) && value && !allowedAreas.includes(value))
        throw Error(`${line}: “${value}” is not in Route Planner’s Area routes list.`)
      cells[field.id] = value
    })
    return { cells }
  })
}
