/**
 * A deliberately messy customer list, so a new user can see the product work
 * in one click without hunting for a file. It is generated text, imported
 * through the same path as any real file. All people, documents, e-mails and
 * phones are made up (the CPFs are the well-known test numbers).
 */

export const SAMPLE_FILE_NAME = "exemplo-clientes.csv";

const ROWS: string[][] = [
  ["Nome", "E-mail", "Telefone", "CPF", "Data de cadastro", "Cidade", "Valor"],
  ["  maria da silva ", "MARIA@EXEMPLO.COM", "11987654321", "529.982.247-25", "05/03/2024", "são paulo", "1.250,50"],
  ["JOÃO PEREIRA", "joao.pereira@exemplo.com", "(21) 98888-7777", "52998224725", "2024-03-07", "Rio de Janeiro ", "980,00"],
  ["ana souza", "ana.souza@@exemplo", "+55 31 97777-6666", "111.444.777-35", "12/03/2024", "belo horizonte", "R$ 2.100,00"],
  ["carlos   lima", "carlos@exemplo.com", "7133334444", "", "15-03-2024", "Salvador", "450,75"],
  ["maria da silva", "maria@exemplo.com", "11987654321", "529.982.247-25", "05/03/2024", "São Paulo", "1.250,50"],
  ["FERNANDA ROCHA", "fernanda.rocha@exemplo.com", "(41) 3333-2222", "390.533.447-05", "20/03/2024", "curitiba", "3.000,00"],
  ["", "sem.nome@exemplo.com", "85999990000", "123", "22/03/2024", "Fortaleza", "75,90"],
  ["  paulo  rego ", "paulo@exemplo", "6199998888", "529.982.247-25", "2024/03/25", "brasília", "620,00"],
];

const quote = (cell: string): string => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell);

/** The sample as CSV text (comma separated, UTF-8). */
export function sampleCsvText(): string {
  return ROWS.map((row) => row.map(quote).join(",")).join("\n") + "\n";
}

/** The sample as bytes, ready for the parsing pipeline. */
export function sampleCsvBuffer(): ArrayBuffer {
  const bytes = new TextEncoder().encode(sampleCsvText());
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
