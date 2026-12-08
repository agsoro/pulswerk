import { useState, useEffect, useRef, useCallback } from 'preact/hooks';
import { t } from '../i18n';
import { apiDelete, apiGet, apiPost, confirmAction, notify } from '../lib';
import { Button, Card, EmptyState, ErrorState, FormField, PageLoader } from '../components/ui';

interface TelemetryKeyDto {
    key: string;
    path: string;
    units?: string;
}

interface DataPoint {
    ts: number;
    value: number | null;
    valueStr: string | null;
}

interface ParsedCsvPoint {
    ts: number;
    value: number | string;
}

export function TelemetryCrudPage({ initialKey }: { initialKey?: string | null } = {}) {
    const [keys, setKeys] = useState<TelemetryKeyDto[]>([]);
    const [keysLoading, setKeysLoading] = useState<boolean>(true);
    const [keysError, setKeysError] = useState<string | null>(null);
    const [selectedKey, setSelectedKey] = useState<string>(initialKey || '');
    const [searchQuery, setSearchQuery] = useState<string>('');

    // Querying state
    const [startQueryDate, setStartQueryDate] = useState<string>(() => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        return d.toISOString().slice(0, 16);
    });
    const [endQueryDate, setEndQueryDate] = useState<string>(() => {
        return new Date().toISOString().slice(0, 16);
    });
    const [queriedData, setQueriedData] = useState<DataPoint[]>([]);
    const [queryLimit, setQueryLimit] = useState<number>(500);
    const [isQuerying, setIsQuerying] = useState<boolean>(false);
    const [queryError, setQueryError] = useState<string>('');

    // Manual insert state
    const [manualDate, setManualDate] = useState<string>(() =>
        new Date().toISOString().slice(0, 16)
    );
    const [manualValue, setManualValue] = useState<string>('');
    const [manualIsString, setManualIsString] = useState<boolean>(false);
    const [isInserting, setIsInserting] = useState<boolean>(false);
    const [insertSuccess, setInsertSuccess] = useState<string>('');
    const [insertError, setInsertError] = useState<string>('');

    // Delete range state
    const [deleteStartDate, setDeleteStartDate] = useState<string>(() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return d.toISOString().slice(0, 16);
    });
    const [deleteEndDate, setDeleteEndDate] = useState<string>(() =>
        new Date().toISOString().slice(0, 16)
    );
    const [isDeletingRange, setIsDeletingRange] = useState<boolean>(false);
    const [deleteSuccess, setDeleteSuccess] = useState<string>('');
    const [deleteError, setDeleteError] = useState<string>('');

    // CSV Import state
    const [csvFile, setCsvFile] = useState<File | null>(null);
    const [parsedPoints, setParsedPoints] = useState<ParsedCsvPoint[]>([]);
    const [csvError, setCsvError] = useState<string>('');
    const [csvSuccess, setCsvSuccess] = useState<string>('');
    const [isUploading, setIsUploading] = useState<boolean>(false);
    const [uploadProgress, setUploadProgress] = useState<number>(0);
    const [uploadCount, setUploadCount] = useState<number>(0);
    const [hasHeader, setHasHeader] = useState<boolean>(true);
    const [tsColumnIdx, setTsColumnIdx] = useState<number>(0);
    const [valColumnIdx, setValColumnIdx] = useState<number>(1);
    const [columns, setColumns] = useState<string[]>([]);
    const [rawRows, setRawRows] = useState<string[][]>([]);

    const fileInputRef = useRef<HTMLInputElement>(null);

    const fetchKeys = useCallback(async () => {
        setKeysLoading(true);
        setKeysError(null);
        try {
            const data = await apiGet<TelemetryKeyDto[]>('/plswk/api/telemetry-keys');
            const list = Array.isArray(data) ? data : [];
            setKeys(list);
            const wanted =
                initialKey && list.some((k) => k.key === initialKey)
                    ? initialKey
                    : list.length > 0
                      ? list[0].key
                      : '';
            if (wanted) {
                setSelectedKey(wanted);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Failed to load telemetry keys';
            console.error('Failed to load telemetry keys', err);
            setKeysError(message);
        } finally {
            setKeysLoading(false);
        }
    }, [initialKey]);

    useEffect(() => {
        void fetchKeys();
    }, [fetchKeys]);

    // Filter telemetry keys based on query
    const filteredKeys = keys.filter(
        (k) =>
            k.key.toLowerCase().includes(searchQuery.toLowerCase()) ||
            k.path.toLowerCase().includes(searchQuery.toLowerCase())
    );

    // Keep selected key updated if list filters and selected key is no longer in filtered list
    useEffect(() => {
        if (filteredKeys.length > 0 && !filteredKeys.some((k) => k.key === selectedKey)) {
            setSelectedKey(filteredKeys[0].key);
        }
    }, [searchQuery, keys]);

    // Fetch existing data points
    const handleQuery = async () => {
        if (!selectedKey) {
            setQueryError(t('crud_err_select_key') || 'Please select a telemetry key');
            return;
        }

        setIsQuerying(true);
        setQueryError('');
        try {
            const startMs = new Date(startQueryDate).getTime();
            const endMs = new Date(endQueryDate).getTime();
            const data = await apiGet<DataPoint[]>('/plswk/api/telemetry/data', {
                params: {
                    key: selectedKey,
                    startTs: startMs,
                    endTs: endMs,
                    limit: queryLimit,
                },
            });
            setQueriedData(Array.isArray(data) ? data : []);
        } catch (err) {
            setQueryError(err instanceof Error ? err.message : 'Failed to query historical data');
        } finally {
            setIsQuerying(false);
        }
    };

    // Manual single point insert
    const handleManualInsert = async (e: Event) => {
        e.preventDefault();
        setInsertSuccess('');
        setInsertError('');

        if (!selectedKey) {
            setInsertError(t('crud_err_select_key') || 'Please select a telemetry key');
            return;
        }
        if (manualValue.trim() === '') {
            setInsertError(t('crud_err_val_required') || 'Value is required');
            return;
        }

        setIsInserting(true);
        try {
            const tsMs = new Date(manualDate).getTime();
            let valueToSend: number | string = manualValue;

            if (!manualIsString) {
                let normalizedVal = manualValue.trim();
                if (normalizedVal.includes(',') && !normalizedVal.includes('.')) {
                    normalizedVal = normalizedVal.replace(',', '.');
                }
                const num = parseFloat(normalizedVal);
                if (isNaN(num)) {
                    setInsertError(t('crud_err_invalid_number') || 'Value must be a valid number');
                    return;
                }
                valueToSend = num;
            }

            await apiPost('/plswk/api/telemetry/data', {
                key: selectedKey,
                ts: tsMs,
                value: valueToSend,
            });

            const msg = t('crud_msg_insert_success') || 'Data point inserted successfully!';
            setInsertSuccess(msg);
            notify.success(msg);
            setManualValue('');
            void handleQuery();
        } catch (err) {
            const message =
                err instanceof Error ? err.message : 'Error communicating with server.';
            setInsertError(message);
            notify.error(message);
        } finally {
            setIsInserting(false);
        }
    };

    // Delete range of points
    const handleDeleteRange = async () => {
        setDeleteSuccess('');
        setDeleteError('');

        if (!selectedKey) {
            setDeleteError(t('crud_err_select_key') || 'Please select a telemetry key');
            return;
        }

        const startMs = new Date(deleteStartDate).getTime();
        const endMs = new Date(deleteEndDate).getTime();

        const template =
            t('crud_confirm_delete_range') ||
            'Are you sure you want to delete data points for {key} from {start} to {end}?';
        const confirmMsg = template
            .replace('{key}', selectedKey)
            .replace('{start}', deleteStartDate)
            .replace('{end}', deleteEndDate);

        const confirmed = await confirmAction(
            confirmMsg,
            t('crud_delete_range') || 'Delete Range'
        );
        if (!confirmed) return;

        setIsDeletingRange(true);
        try {
            await apiDelete('/plswk/api/telemetry/data', {
                params: {
                    key: selectedKey,
                    startTs: startMs,
                    endTs: endMs,
                },
            });

            const msg = t('crud_msg_delete_success') || 'Range deleted successfully!';
            setDeleteSuccess(msg);
            notify.success(msg);
            void handleQuery();
        } catch (err) {
            const message =
                err instanceof Error ? err.message : 'Error communicating with server.';
            setDeleteError(message);
            notify.error(message);
        } finally {
            setIsDeletingRange(false);
        }
    };

    // Delete single point from list table
    const handleDeleteSingle = async (ts: number) => {
        const confirmed = await confirmAction(
            t('crud_confirm_delete_point') || 'Delete this data point?',
            'Delete Data Point'
        );
        if (!confirmed) return;

        try {
            await apiDelete('/plswk/api/telemetry/data', {
                params: {
                    key: selectedKey,
                    startTs: ts,
                    endTs: ts,
                },
            });
            notify.success('Data point deleted.');
            void handleQuery();
        } catch (err) {
            const message =
                err instanceof Error ? err.message : 'Error deleting data point.';
            console.error(err);
            notify.error(message);
        }
    };

    // CSV Parse Logic
    const parseCSV = (text: string) => {
        setCsvError('');
        setCsvSuccess('');
        try {
            const lines = text
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter((line) => line.length > 0);
            if (lines.length === 0) {
                setCsvError(t('crud_err_empty_csv') || 'CSV content is empty.');
                return;
            }

            const separator = text.includes(';') ? ';' : ',';
            const parsedRows = lines.map((line) =>
                line.split(separator).map((col) => {
                    let cleaned = col.trim();
                    if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
                        cleaned = cleaned.slice(1, -1);
                    }
                    return cleaned;
                })
            );

            setRawRows(parsedRows);

            if (hasHeader) {
                setColumns(parsedRows[0]);
            } else {
                const maxCols = Math.max(...parsedRows.map((r) => r.length));
                const cols: string[] = [];
                for (let i = 0; i < maxCols; i++) cols.push(`Column ${i + 1}`);
                setColumns(cols);
            }
        } catch (err) {
            setCsvError(err instanceof Error ? err.message : 'Failed to parse CSV file.');
        }
    };

    // Parse specific columns from CSV rows to telemetry points
    useEffect(() => {
        if (rawRows.length === 0) return;

        const dataRows = hasHeader ? rawRows.slice(1) : rawRows;
        const pts: ParsedCsvPoint[] = [];
        let parseFailures = 0;

        for (let i = 0; i < dataRows.length; i++) {
            const row = dataRows[i];
            if (row.length <= Math.max(tsColumnIdx, valColumnIdx)) continue;

            const rawTs = row[tsColumnIdx];
            const rawVal = row[valColumnIdx];

            let tsMs = 0;
            if (/^\d+$/.test(rawTs)) {
                const parsedInt = parseInt(rawTs, 10);
                tsMs = rawTs.length === 10 ? parsedInt * 1000 : parsedInt;
            } else {
                tsMs = new Date(rawTs).getTime();
            }

            let valObj: number | string = rawVal;
            let valNormalized = rawVal.trim();

            if (valNormalized.includes(',') && !valNormalized.includes('.')) {
                valNormalized = valNormalized.replace(',', '.');
            } else if (valNormalized.includes(',') && valNormalized.includes('.')) {
                if (valNormalized.indexOf(',') > valNormalized.indexOf('.')) {
                    valNormalized = valNormalized.replace(/\./g, '').replace(',', '.');
                } else {
                    valNormalized = valNormalized.replace(/,/g, '');
                }
            }

            const parsedFloat = parseFloat(valNormalized);
            if (!isNaN(parsedFloat)) {
                valObj = parsedFloat;
            } else if (rawVal.toLowerCase() === 'true') {
                valObj = 1.0;
            } else if (rawVal.toLowerCase() === 'false') {
                valObj = 0.0;
            }

            if (!isNaN(tsMs) && tsMs > 0 && rawVal !== undefined) {
                pts.push({ ts: tsMs, value: valObj });
            } else {
                parseFailures++;
            }
        }

        setParsedPoints(pts);

        if (pts.length === 0) {
            setCsvError(
                t('crud_err_no_valid_rows') ||
                    'Could not parse any valid timestamp/value pairs.'
            );
        } else if (parseFailures > 0) {
            const template =
                t('crud_msg_parsed_with_warnings') ||
                'Parsed {parsed} rows ({failed} skipped due to invalid formats).';
            const msg = template
                .replace('{parsed}', pts.length.toString())
                .replace('{failed}', parseFailures.toString());
            setCsvSuccess(msg);
        } else {
            const template = t('crud_msg_parsed_success') || 'Successfully parsed {count} rows.';
            const msg = template.replace('{count}', pts.length.toString());
            setCsvSuccess(msg);
        }
    }, [rawRows, hasHeader, tsColumnIdx, valColumnIdx]);

    const handleFileChange = (e: Event) => {
        const input = e.target as HTMLInputElement;
        if (input.files && input.files[0]) {
            const file = input.files[0];
            setCsvFile(file);

            const reader = new FileReader();
            reader.onload = (event) => {
                const text = event.target?.result as string;
                parseCSV(text);
            };
            reader.readAsText(file);
        }
    };

    // Bulk upload parsed CSV data in chunks
    const handleBulkUpload = async () => {
        if (!selectedKey) {
            setCsvError(t('crud_err_select_key') || 'Please select a telemetry key');
            return;
        }
        if (parsedPoints.length === 0) {
            setCsvError(t('crud_err_no_data_to_upload') || 'No data parsed to upload.');
            return;
        }

        setIsUploading(true);
        setUploadProgress(0);
        setUploadCount(0);
        setCsvError('');

        const chunkSize = 500;
        const total = parsedPoints.length;
        let successCount = 0;

        for (let i = 0; i < total; i += chunkSize) {
            const chunk = parsedPoints.slice(i, i + chunkSize);
            try {
                await apiPost('/plswk/api/telemetry/data/batch', {
                    key: selectedKey,
                    points: chunk,
                });

                successCount += chunk.length;
                setUploadCount(successCount);
                setUploadProgress(Math.round((successCount / total) * 100));
            } catch (err) {
                const errMsg = err instanceof Error ? err.message : 'Chunk upload failed';
                const template =
                    t('crud_err_upload_failed') || 'Upload failed at row {success} of {total}.';
                const msg = template
                    .replace('{success}', successCount.toString())
                    .replace('{total}', total.toString());
                const fullMsg = `${msg} Error: ${errMsg}`;
                setCsvError(fullMsg);
                notify.error(fullMsg);
                setIsUploading(false);
                void handleQuery();
                return;
            }
        }

        const template =
            t('crud_msg_upload_complete') ||
            'Import completed! Successfully uploaded {count} data points.';
        const msg = template.replace('{count}', successCount.toString());
        setCsvSuccess(msg);
        notify.success(msg);
        setIsUploading(false);
        setCsvFile(null);
        setParsedPoints([]);
        setRawRows([]);
        if (fileInputRef.current) fileInputRef.current.value = '';
        void handleQuery();
    };

    const formatDateTime = (ts: number): string => new Date(ts).toLocaleString();

    if (keysLoading) {
        return <PageLoader label={t('loading')} />;
    }

    if (keysError && keys.length === 0) {
        return <ErrorState message={keysError} onRetry={() => void fetchKeys()} />;
    }

    return (
        <div class="flex flex-col gap-6 w-full page-enter">
            {/* Header section with telemetry key selector */}
            <Card padding="lg" className="rounded-2xl border-white/5 flex flex-col md:flex-row gap-6 items-end">
                <FormField
                    label={t('crud_select_telemetry_key') || 'Select Telemetry Key'}
                    className="flex-1 w-full"
                >
                    <select
                        class="form-select w-full"
                        value={selectedKey}
                        onChange={(e) => setSelectedKey((e.target as HTMLSelectElement).value)}
                    >
                        {filteredKeys.map((k) => (
                            <option key={k.key} value={k.key}>
                                {k.path} ({k.key})
                            </option>
                        ))}
                    </select>
                </FormField>

                <FormField
                    label={t('crud_filter_keys') || 'Search Keys'}
                    className="w-full md:w-80"
                >
                    <input
                        type="text"
                        class="form-input"
                        placeholder="Search key or path..."
                        value={searchQuery}
                        onInput={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
                    />
                </FormField>
            </Card>

            <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Left side actions: Manual Insertion & Range Deletion */}
                <div class="lg:col-span-5 flex flex-col gap-6 w-full">
                    {/* Manual entry Card */}
                    <Card padding="lg" className="rounded-2xl border-white/5 flex flex-col gap-4">
                        <h3 class="text-base font-bold text-white flex items-center gap-2">
                            <i class="fas fa-plus text-sky-400" aria-hidden="true"></i>
                            {t('crud_add_datapoint') || 'Add Data Point'}
                        </h3>

                        <form onSubmit={(e) => void handleManualInsert(e)} class="flex flex-col gap-4">
                            <FormField label={t('crud_timestamp') || 'Timestamp'}>
                                <input
                                    type="datetime-local"
                                    class="form-input"
                                    value={manualDate}
                                    onChange={(e) =>
                                        setManualDate((e.target as HTMLInputElement).value)
                                    }
                                    step="1"
                                />
                            </FormField>

                            <FormField label={t('crud_value') || 'Value'}>
                                <input
                                    type="text"
                                    class="form-input font-mono"
                                    placeholder="e.g. 23.5 or Active"
                                    value={manualValue}
                                    onInput={(e) =>
                                        setManualValue((e.target as HTMLInputElement).value)
                                    }
                                />
                            </FormField>

                            <div class="flex items-center gap-2 py-1">
                                <input
                                    type="checkbox"
                                    id="manualIsString"
                                    class="w-4 h-4 rounded bg-slate-900 border-slate-700 text-sky-400 focus:ring-sky-400 cursor-pointer"
                                    checked={manualIsString}
                                    onChange={(e) =>
                                        setManualIsString((e.target as HTMLInputElement).checked)
                                    }
                                />
                                <label
                                    for="manualIsString"
                                    class="text-xs text-slate-300 font-semibold cursor-pointer"
                                >
                                    {t('crud_store_as_string') || 'Store as text/string value'}
                                </label>
                            </div>

                            {insertSuccess && (
                                <div class="text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-2 rounded-lg">
                                    {insertSuccess}
                                </div>
                            )}
                            {insertError && <ErrorState compact message={insertError} />}

                            <Button
                                type="submit"
                                variant="primary"
                                icon="fa-save"
                                loading={isInserting}
                                className="w-full py-2.5"
                            >
                                {t('crud_btn_insert') || 'Insert Record'}
                            </Button>
                        </form>
                    </Card>

                    {/* Delete range Card */}
                    <Card padding="lg" className="rounded-2xl border-white/5 flex flex-col gap-4">
                        <h3 class="text-base font-bold text-white flex items-center gap-2">
                            <i class="fas fa-trash-alt text-red-400" aria-hidden="true"></i>
                            {t('crud_delete_range') || 'Delete Range'}
                        </h3>

                        <div class="flex flex-col gap-3">
                            <div class="grid grid-cols-2 gap-3">
                                <FormField label={t('crud_start') || 'Start'}>
                                    <input
                                        type="datetime-local"
                                        class="form-input"
                                        value={deleteStartDate}
                                        onChange={(e) =>
                                            setDeleteStartDate(
                                                (e.target as HTMLInputElement).value
                                            )
                                        }
                                    />
                                </FormField>
                                <FormField label={t('crud_end') || 'End'}>
                                    <input
                                        type="datetime-local"
                                        class="form-input"
                                        value={deleteEndDate}
                                        onChange={(e) =>
                                            setDeleteEndDate((e.target as HTMLInputElement).value)
                                        }
                                    />
                                </FormField>
                            </div>

                            {deleteSuccess && (
                                <div class="text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-2 rounded-lg">
                                    {deleteSuccess}
                                </div>
                            )}
                            {deleteError && <ErrorState compact message={deleteError} />}

                            <Button
                                variant="danger"
                                icon="fa-trash"
                                loading={isDeletingRange}
                                onClick={() => void handleDeleteRange()}
                                className="w-full py-2.5"
                            >
                                {t('crud_btn_delete_range') || 'Delete Selected Range'}
                            </Button>
                        </div>
                    </Card>
                </div>

                {/* Right side CSV Importer Card */}
                <div class="lg:col-span-7 w-full">
                    <Card
                        padding="lg"
                        className="rounded-2xl border-white/5 flex flex-col gap-4 min-h-[460px]"
                    >
                        <h3 class="text-base font-bold text-white flex items-center gap-2">
                            <i class="fas fa-file-csv text-sky-400" aria-hidden="true"></i>
                            {t('crud_import_csv') || 'Bulk CSV Import'}
                        </h3>

                        <div class="flex flex-col gap-4">
                            {/* Drag and Drop zone */}
                            <div
                                onClick={() => fileInputRef.current?.click()}
                                class="border-2 border-dashed border-slate-700 hover:border-sky-400/50 hover:bg-sky-400/5 rounded-2xl p-8 text-center cursor-pointer transition-all duration-200"
                            >
                                <input
                                    ref={fileInputRef}
                                    type="file"
                                    accept=".csv,.txt"
                                    class="hidden"
                                    onChange={handleFileChange}
                                />
                                <i
                                    class="fas fa-cloud-upload-alt text-slate-500 text-3xl mb-2"
                                    aria-hidden="true"
                                ></i>
                                <p class="text-sm font-semibold text-slate-300">
                                    {csvFile
                                        ? csvFile.name
                                        : t('crud_drag_csv_here') ||
                                          'Drag & Drop CSV file, or click to select'}
                                </p>
                                <p class="text-xs text-slate-500 mt-1">
                                    Supports Timestamp, Value mappings
                                </p>
                            </div>

                            {/* Parsing Options */}
                            {rawRows.length > 0 && (
                                <div class="p-4 bg-slate-900/60 border border-slate-800 rounded-xl flex flex-col gap-4">
                                    <div class="flex items-center gap-4">
                                        <div class="flex items-center gap-2">
                                            <input
                                                type="checkbox"
                                                id="hasHeader"
                                                class="w-4 h-4 rounded bg-slate-950 border-slate-700 text-sky-400 focus:ring-sky-400"
                                                checked={hasHeader}
                                                onChange={(e) =>
                                                    setHasHeader(
                                                        (e.target as HTMLInputElement).checked
                                                    )
                                                }
                                            />
                                            <label
                                                for="hasHeader"
                                                class="text-xs text-slate-300 font-semibold cursor-pointer"
                                            >
                                                {t('crud_csv_has_header') || 'CSV has headers'}
                                            </label>
                                        </div>
                                    </div>

                                    <div class="grid grid-cols-2 gap-4">
                                        <FormField
                                            label={
                                                t('crud_col_timestamp') || 'Timestamp Column'
                                            }
                                        >
                                            <select
                                                class="form-select text-xs"
                                                value={tsColumnIdx}
                                                onChange={(e) =>
                                                    setTsColumnIdx(
                                                        parseInt(
                                                            (e.target as HTMLSelectElement).value,
                                                            10
                                                        )
                                                    )
                                                }
                                            >
                                                {columns.map((col, idx) => (
                                                    <option key={idx} value={idx}>
                                                        {col} (col {idx + 1})
                                                    </option>
                                                ))}
                                            </select>
                                        </FormField>
                                        <FormField label={t('crud_col_value') || 'Value Column'}>
                                            <select
                                                class="form-select text-xs"
                                                value={valColumnIdx}
                                                onChange={(e) =>
                                                    setValColumnIdx(
                                                        parseInt(
                                                            (e.target as HTMLSelectElement).value,
                                                            10
                                                        )
                                                    )
                                                }
                                            >
                                                {columns.map((col, idx) => (
                                                    <option key={idx} value={idx}>
                                                        {col} (col {idx + 1})
                                                    </option>
                                                ))}
                                            </select>
                                        </FormField>
                                    </div>
                                </div>
                            )}

                            {csvError && <ErrorState compact message={csvError} />}
                            {csvSuccess && (
                                <div class="text-xs bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-3 py-2 rounded-lg">
                                    {csvSuccess}
                                </div>
                            )}

                            {/* Upload progress */}
                            {isUploading && (
                                <div class="flex flex-col gap-2 p-3 bg-slate-900 border border-slate-800 rounded-xl">
                                    <div class="flex justify-between text-xs font-semibold text-slate-300">
                                        <span>{t('crud_uploading') || 'Uploading...'}</span>
                                        <span>
                                            {uploadCount} / {parsedPoints.length} ({uploadProgress}
                                            %)
                                        </span>
                                    </div>
                                    <div class="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                                        <div
                                            class="bg-sky-400 h-full transition-all duration-300"
                                            style={{ width: `${uploadProgress}%` }}
                                        ></div>
                                    </div>
                                </div>
                            )}

                            {/* Preview parsed values */}
                            {parsedPoints.length > 0 && !isUploading && (
                                <div class="flex flex-col gap-2">
                                    <div class="text-xs font-bold text-slate-400 uppercase tracking-wider">
                                        {t('crud_preview') || 'Data Preview'}
                                    </div>
                                    <div class="max-h-36 overflow-y-auto border border-white/5 rounded-xl bg-slate-900/40">
                                        <table class="lv-table text-xs">
                                            <thead>
                                                <tr>
                                                    <th>Row</th>
                                                    <th>Time</th>
                                                    <th class="font-mono">Value</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {parsedPoints.slice(0, 5).map((pt, idx) => (
                                                    <tr key={idx}>
                                                        <td class="text-slate-500">#{idx + 1}</td>
                                                        <td>{formatDateTime(pt.ts)}</td>
                                                        <td class="text-sky-400 font-mono font-bold">
                                                            {pt.value.toString()}
                                                        </td>
                                                    </tr>
                                                ))}
                                                {parsedPoints.length > 5 && (
                                                    <tr>
                                                        <td
                                                            colspan={3}
                                                            class="p-2 text-center text-slate-500 font-medium italic border-none"
                                                        >
                                                            ...and {parsedPoints.length - 5} more
                                                            rows
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                    </div>

                                    <Button
                                        variant="primary"
                                        icon="fa-file-import"
                                        onClick={() => void handleBulkUpload()}
                                        className="w-full py-3 mt-2 shadow-[0_0_15px_rgba(56,189,248,0.2)]"
                                    >
                                        {t('crud_btn_import') || 'Import Parsed Points'}
                                    </Button>
                                </div>
                            )}
                        </div>
                    </Card>
                </div>
            </div>

            {/* Bottom section: Query existing historical records table */}
            <Card padding="lg" className="rounded-2xl border-white/5 flex flex-col gap-6">
                <div class="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <h3 class="text-base font-bold text-white flex items-center gap-2">
                        <i class="fas fa-list-ul text-sky-400" aria-hidden="true"></i>
                        {t('crud_view_history') || 'Query Historical Data'}
                    </h3>

                    <div class="flex flex-wrap items-center gap-3 w-full md:w-auto">
                        <div class="flex items-center gap-1 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-1.5">
                            <label class="text-[0.7rem] uppercase tracking-wider font-bold text-slate-400 mr-2">
                                {t('crud_start') || 'Start'}
                            </label>
                            <input
                                type="datetime-local"
                                class="bg-transparent border-none outline-none text-xs text-white"
                                value={startQueryDate}
                                onChange={(e) =>
                                    setStartQueryDate((e.target as HTMLInputElement).value)
                                }
                            />
                        </div>

                        <div class="flex items-center gap-1 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-1.5">
                            <label class="text-[0.7rem] uppercase tracking-wider font-bold text-slate-400 mr-2">
                                {t('crud_end') || 'End'}
                            </label>
                            <input
                                type="datetime-local"
                                class="bg-transparent border-none outline-none text-xs text-white"
                                value={endQueryDate}
                                onChange={(e) =>
                                    setEndQueryDate((e.target as HTMLInputElement).value)
                                }
                            />
                        </div>

                        <div class="flex items-center gap-1 bg-slate-900/60 border border-slate-700/60 rounded-xl px-3 py-1.5 w-28">
                            <label class="text-[0.7rem] uppercase tracking-wider font-bold text-slate-400 mr-2">
                                {t('crud_limit') || 'Limit'}
                            </label>
                            <select
                                class="bg-transparent border-none outline-none text-xs text-white cursor-pointer w-full"
                                value={queryLimit}
                                onChange={(e) =>
                                    setQueryLimit(
                                        parseInt((e.target as HTMLSelectElement).value, 10)
                                    )
                                }
                            >
                                <option value={100}>100</option>
                                <option value={500}>500</option>
                                <option value={1000}>1000</option>
                                <option value={5000}>5000</option>
                            </select>
                        </div>

                        <Button
                            variant="primary"
                            size="sm"
                            icon="fa-search"
                            loading={isQuerying}
                            onClick={() => void handleQuery()}
                        >
                            {t('crud_btn_query') || 'Query'}
                        </Button>
                    </div>
                </div>

                {queryError && (
                    <ErrorState
                        compact
                        message={queryError}
                        onRetry={() => void handleQuery()}
                    />
                )}

                {/* Query Result table */}
                <div class="max-h-[500px] overflow-y-auto border border-white/5 rounded-xl bg-slate-900/20">
                    {queriedData.length === 0 ? (
                        isQuerying ? (
                            <PageLoader label={t('loading') || 'Loading data...'} />
                        ) : (
                            <EmptyState
                                compact
                                icon="fa-database"
                                title={t('crud_no_data') || 'No data points matching query range.'}
                                description="Adjust the time range or click Query to load historical values."
                            />
                        )
                    ) : (
                        <table class="lv-table text-sm">
                            <thead>
                                <tr class="sticky top-0 backdrop-blur-md bg-slate-900/80">
                                    <th>#</th>
                                    <th>Time</th>
                                    <th class="font-mono">Value</th>
                                    <th class="text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {queriedData.map((pt, idx) => (
                                    <tr key={pt.ts}>
                                        <td class="text-slate-500">#{idx + 1}</td>
                                        <td class="font-semibold">{formatDateTime(pt.ts)}</td>
                                        <td class="text-sky-400 font-mono font-black">
                                            {pt.value != null ? pt.value : pt.valueStr}
                                        </td>
                                        <td class="text-right">
                                            <Button
                                                variant="danger"
                                                size="sm"
                                                icon="fa-trash-alt"
                                                title="Delete this point"
                                                aria-label="Delete this point"
                                                onClick={() => void handleDeleteSingle(pt.ts)}
                                                className="px-2 py-1"
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            </Card>
        </div>
    );
}
