import Papa from 'papaparse'
import { setupHeader } from './header';
import { initRuns } from './runs';
import { setFavoritesFile } from './favorites';

const MAX_CSV_BYTES = 32 * 1024 * 1024;
const MAX_CSV_CELLS = 2_000_000;

// Open CSV and the sample menu both load through here
export async function loadFile(file: File) {
    if (!file.name.endsWith('.csv')) {
        throw new Error("File must be a CSV.")
    }

    const data: string[][] = await parseCSV(file)
    if (data.length < 2) {
        throw new Error(`No CSV data rows could be read from ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB). The file may be empty or too large for the browser. Try a smaller export.`)
    }
    setupHeader(data)
    initRuns()
    setFavoritesFile(file.name)
}

function parseCSV(file: File): Promise<string[][]> {
    if (file.size > MAX_CSV_BYTES) {
        return Promise.reject(new Error(
            `This CSV is ${(file.size / 1024 / 1024).toFixed(1)} MiB. The explorer accepts regular data CSVs up to 32 MiB. For a multi-run batch, use Open batch CSV to upload and browse one run at a time.`
        ));
    }
    return new Promise((resolve, reject) => {
        const rows: string[][] = [];
        let cells = 0;
        let failed = false;
        Papa.parse<string[]>(file, {
            header: false,
            skipEmptyLines: true,
            chunkSize: 1024 * 1024,
            chunk: (results, parser) => {
                const error = results.errors.find(error => error.code !== 'UndetectableDelimiter');
                if (error) {
                    failed = true;
                    reject(new Error(error.message));
                    parser.abort();
                    return;
                }
                for (const row of results.data) {
                    cells += row.length;
                    if (cells > MAX_CSV_CELLS) {
                        failed = true;
                        rows.length = 0;
                        reject(new Error('This CSV has too many cells for the explorer. Export fewer runs or fewer observations.'));
                        parser.abort();
                        return;
                    }
                    rows.push(row);
                }
            },
            complete: () => {
                if (!failed) resolve(rows);
            },
            error: (error) => {
                reject(error);
            }
        });
    });
}

export { parseCSV }

// Original dataset is stored separately from the plotted dataset.
let originalData: string[][] | null = null;

export async function loadOriginalFile(
    file: File,
    hasHeaders: boolean
): Promise<number> {
    if (!file.name.toLowerCase().endsWith('.csv')) {
        throw new Error('Original dataset must be a CSV file.');
    }

    const data = await parseCSV(file) as string[][];

    if (data.length === 0 || (hasHeaders && data.length < 2)) {
        throw new Error('Original dataset must contain at least one data row.');
    }

    if (!hasHeaders) {
        const columnCount = data[0].length;

        const generatedHeaders = Array.from(
            { length: columnCount },
            (_, i) => `column_${i}`
        );

        data.unshift(generatedHeaders);
    }

    originalData = data;
    return data.length - 1;
}

export function getOriginalData(): string[][] | null {
    return originalData;
}


export function matchOriginalRows(
    processedData: string[][],
    idColumn: string = 'index'
): number[] {
    if (!originalData) {
        throw new Error('No original dataset has been uploaded.');
    }

    const possibleIdColumns = [
    idColumn,
    'index',
    'original_index',
    'row_index',
    'row_id',
    'sample_id'
    ];

    const idColumnIndex = processedData[0].findIndex(
        column => possibleIdColumns.includes(column.trim().toLowerCase())
    );

    if (idColumnIndex === -1) {
        throw new Error(
            `Processed dataset must contain a row ID column, such as "index", "row_id", or "sample_id".`
        );
    }

    const originalRowCount = originalData.length - 1;
    const matchedRows: number[] = [];

    for (let i = 1; i < processedData.length; i++) {
        const rowId = Number(processedData[i][idColumnIndex]);

        if (!Number.isSafeInteger(rowId) ||
            rowId < 0 ||
            rowId >= originalRowCount) {
            throw new Error(
                `Invalid row ID "${processedData[i][idColumnIndex]}" at processed CSV row ${i + 1}.`
            );
        }

        matchedRows.push(rowId);
    }

    return matchedRows;
}
