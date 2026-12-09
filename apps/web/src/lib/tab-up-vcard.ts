interface TabUpContact {
  phone?: string | null
  email?: string | null
}

export function downloadTabUpVCard({ phone, email }: TabUpContact) {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Tab Up', 'N:Tab Up;;;;']
  if (phone) lines.push(`TEL;TYPE=CELL:${phone}`)
  if (email) lines.push(`EMAIL:${email}`)
  lines.push('END:VCARD')

  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/vcard' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'TabUp.vcf'
  link.click()
  URL.revokeObjectURL(url)
}
