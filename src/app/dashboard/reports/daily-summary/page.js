'use client';

import { useState, useEffect, Fragment } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '../../../../lib/firebase';
import { collection, getDocs, query, where, doc, getDoc, orderBy } from 'firebase/firestore';
import toast, { Toaster } from 'react-hot-toast';

const statKeys = [
    'totalM', 'totalF', 'totalSum', 
    'presentM', 'presentF', 'presentSum', 
    'leaveM', 'leaveF', 'leaveSum', 
    'absentM', 'absentF', 'absentSum'
];

const totalKeys = ['totalM', 'totalF', 'totalSum'];

export default function DailySummaryPageFinal() {
    const router = useRouter();
    const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
    const [academicYears, setAcademicYears] = useState(['2569']);
    const [reportData, setReportData] = useState(null);
    const [printMode, setPrintMode] = useState('merged');
    const [isLoading, setIsLoading] = useState(false);

    useEffect(() => {
        const fetchSettings = async () => {
            try {
                const docSnap = await getDoc(doc(db, "system_settings", "main_config"));
                if (docSnap.exists() && docSnap.data().academicYears) {
                    setAcademicYears(docSnap.data().academicYears.sort().reverse());
                }
            } catch (err) {
                console.warn("Settings fetch skipped:", err);
            }
        };
        fetchSettings();
    }, []);

    const Signatures = () => (
        <div style={{ display: 'flex', justifyContent: 'space-around', textAlign: 'center', marginTop: '14px', fontSize: '11px', width: '100%' }}>
            {[
                { n: "นางสาวสุพรรัตน์ ดำเพ็ง", p: "รองผู้อำนวยการฝ่ายบริหารงานทั่วไป" },
                { n: "ดร.ประชากร บริบูรณ์", p: "ผู้อำนวยการวิทยาลัยเทคโนโลยีพณิชยการสิชล", isDirector: true }
            ].map((s, i) => (
                <div key={i} style={{ width: '40%', position: 'relative' }}>
                    <p style={{ marginBottom: '6px' }}>ลงชื่อ.........................................</p>
                    {s.isDirector && (
                        <div style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', top: '-16px', pointerEvents: 'none' }}>
                            <img src="/ลายเซ็น-ผอ-Nobg.png" alt="ลายเซ็น ผอ." style={{ height: '40px', margin: '0 auto', objectFit: 'contain' }} onError={(e) => e.target.style.display = 'none'} />
                        </div>
                    )}
                    <p style={{ fontWeight: 'bold', position: 'relative', zIndex: 1 }}>({s.n})</p>
                    <p>{s.p}</p>
                </div>
            ))}
        </div>
    );

    const generateReport = async () => {
        setIsLoading(true);
        try {
            let hasHolidayRecord = false;
            let holidayNoteFound = '';

            if (selectedDate.endsWith('-10-23')) {
                hasHolidayRecord = true;
                holidayNoteFound = 'วันปิยมหาราช';
            }

            // เก็บ ID ของกิจกรรมเข้าแถวทั้งหมด (รองรับทั้งภาคเรียนที่ 1 และภาคเรียนที่ 2)
            let flagActivityIds = [];
            try {
                const actSnap = await getDocs(collection(db, "activities"));
                flagActivityIds = actSnap.docs
                    .filter(d => {
                        const aName = String(d.data().activityName || '');
                        return aName.includes("เข้าแถว") || aName.includes("หน้าเสาธง");
                    })
                    .map(d => d.id);
            } catch (err) {
                console.warn("Activities query skipped:", err);
            }

            const attMap = {};
            try {
                const attSnap = await getDocs(query(collection(db, "attendance"), where("date", "==", selectedDate)));
                attSnap.docs.forEach(d => {
                    const data = d.data();
                    const matchesActivity = flagActivityIds.length > 0
                        ? (!data.activityId || flagActivityIds.includes(data.activityId))
                        : true;
                    if (!matchesActivity) return;

                    attMap[data.studentId] = data.status;
                    const statusStr = String(data.status || '').trim();
                    const noteStr = String(data.holidayNote || '').trim();

                    if (statusStr === 'วันหยุด' || statusStr.includes('วันหยุด') || noteStr.length > 0) {
                        hasHolidayRecord = true;
                        if (noteStr && !holidayNoteFound) {
                            holidayNoteFound = noteStr;
                        }
                    }
                });
            } catch (err) {
                console.warn("Attendance query skipped (quota/network):", err);
            }

            const summary = {};
            const classAliasToLabel = {};
            try {
                const classSnap = await getDocs(query(collection(db, "classrooms"), orderBy("className")));
                classSnap.docs.forEach(d => {
                    const rawName = String(d.data().className || '').trim();
                    const dept = String(d.data().department || '').trim();
                    const fullLabel = `${rawName} ${dept}`.trim() || d.id;
                    summary[fullLabel] = { 
                        totalM: 0, totalF: 0, totalSum: 0, 
                        presentM: 0, presentF: 0, presentSum: 0, 
                        leaveM: 0, leaveF: 0, leaveSum: 0, 
                        absentM: 0, absentF: 0, absentSum: 0,
                        isInternshipOrDual: false
                    };
                    classAliasToLabel[d.id.trim()] = fullLabel;
                    if (rawName) classAliasToLabel[rawName] = fullLabel;
                    classAliasToLabel[fullLabel] = fullLabel;
                });
            } catch (err) {
                console.warn("Classrooms query skipped:", err);
            }

            const resolveClassLabel = (rawClassId) => {
                const trimmed = String(rawClassId || '').trim();
                if (!trimmed) return '';
                if (classAliasToLabel[trimmed]) return classAliasToLabel[trimmed];
                if (summary[trimmed]) return trimmed;
                const matchedKey = Object.keys(summary).find(k => k.startsWith(trimmed + ' ') || trimmed.startsWith(k + ' '));
                return matchedKey || trimmed;
            };

            try {
                const studSnap = await getDocs(collection(db, "students"));
                const classStatuses = {};

                studSnap.docs.forEach(doc => {
                    const student = doc.data();
                    if (student.status === "จำหน่าย" || !student.classId) return;
                    const label = resolveClassLabel(student.classId);
                    if (!label) return;
                    if (!summary[label]) {
                        summary[label] = {
                            totalM: 0, totalF: 0, totalSum: 0,
                            presentM: 0, presentF: 0, presentSum: 0,
                            leaveM: 0, leaveF: 0, leaveSum: 0,
                            absentM: 0, absentF: 0, absentSum: 0,
                            isInternshipOrDual: false
                        };
                    }
                    const status = attMap[doc.id];
                    if (!classStatuses[label]) classStatuses[label] = [];
                    if (status) classStatuses[label].push(status);
                });

                Object.keys(summary).forEach(className => {
                    const statuses = classStatuses[className] || [];
                    const isSpecial = !hasHolidayRecord && (
                        className.includes('ทวิภาคี') || 
                        (statuses.length > 0 && statuses.every(s => s === 'ฝึกงาน' || s === 'ทวิภาคี'))
                    );
                    summary[className].isInternshipOrDual = isSpecial;
                });

                studSnap.docs.forEach(doc => {
                    const student = doc.data();
                    const label = resolveClassLabel(student.classId);
                    if (student.status === "จำหน่าย" || !label || !summary[label]) return;
                    const isMale = (student.gender || 'ชาย') === 'ชาย';
                    const status = attMap[doc.id];
                    const data = summary[label];
                    
                    if (isMale) data.totalM++; else data.totalF++;
                    data.totalSum++;

                    if (hasHolidayRecord || status === 'วันหยุด') {
                        return;
                    }

                    if (data.isInternshipOrDual) {
                        if (isMale) data.presentM++; else data.presentF++;
                        data.presentSum++;
                    } else if (status) {
                        if (['มา', 'สาย', 'ลาครึ่งวัน', 'ฝึกงาน', 'ทวิภาคี', 'เข้าร่วม'].includes(status)) {
                            if (isMale) data.presentM++; else data.presentF++;
                            data.presentSum++;
                        } else if (status.includes('ลา') || status === 'ลาเต็ม' || status === 'ลาทั้งวัน') {
                            if (isMale) data.leaveM++; else data.leaveF++;
                            data.leaveSum++;
                        } else if (['ขาด', 'ไม่เข้าร่วม'].includes(status)) {
                            if (isMale) data.absentM++; else data.absentF++;
                            data.absentSum++;
                        }
                    }
                });
            } catch (err) {
                console.warn("Students query skipped:", err);
            }
            
            const povochorTotal = { totalM: 0, totalF: 0, totalSum: 0, presentM: 0, presentF: 0, presentSum: 0, leaveM: 0, leaveF: 0, leaveSum: 0, absentM: 0, absentF: 0, absentSum: 0 };
            const povosorTotal = { totalM: 0, totalF: 0, totalSum: 0, presentM: 0, presentF: 0, presentSum: 0, leaveM: 0, leaveF: 0, leaveSum: 0, absentM: 0, absentF: 0, absentSum: 0 };
            const grandTotal = { totalM: 0, totalF: 0, totalSum: 0, presentM: 0, presentF: 0, presentSum: 0, leaveM: 0, leaveF: 0, leaveSum: 0, absentM: 0, absentF: 0, absentSum: 0 };
            
            Object.entries(summary).forEach(([id, data]) => {
                if (id.includes('ปวช')) statKeys.forEach(k => povochorTotal[k] += data[k]);
                else if (id.includes('ปวส')) statKeys.forEach(k => povosorTotal[k] += data[k]);
                statKeys.forEach(k => grandTotal[k] += data[k]);
            });

            setReportData({ 
                isHoliday: hasHolidayRecord, 
                holidayNote: holidayNoteFound || 'วันหยุดราชการ / วันหยุดพิเศษ',
                summary, povochorTotal, povosorTotal, grandTotal 
            });
            toast.success("สร้างรายงานสำเร็จ");
        } catch (e) { toast.error("Error: " + e.message); } finally { setIsLoading(false); }
    };

    const Header = ({ title }) => (
        <div style={{ textAlign: 'center', marginBottom: '10px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
            <img src="/logo.png" style={{ width: '42px', height: 'auto', marginBottom: '3px', display: 'block', marginLeft: 'auto', marginRight: 'auto' }} alt="Logo" />
            <h2 style={{ fontWeight: 'bold', fontSize: '15px', margin: '0 0 2px 0', textAlign: 'center', width: '100%' }}>{title}</h2>
            <p style={{ fontSize: '11.5px', margin: '0 0 1px 0', textAlign: 'center', width: '100%' }}>วิทยาลัยเทคโนโลยีพณิชยการสิชล</p>
            <p style={{ fontSize: '11.5px', margin: 0, textAlign: 'center', width: '100%' }}>ประจำวัน {new Date(selectedDate).toLocaleDateString('th-TH', { dateStyle: 'full' })}</p>
        </div>
    );

    const renderStatCell = (row, k) => {
        if (reportData.isHoliday) {
            return totalKeys.includes(k) ? row[k] : '';
        }
        return row[k];
    };

    const renderTotalCell = (totalObj, k) => {
        if (reportData.isHoliday) {
            return totalKeys.includes(k) ? totalObj[k] : '';
        }
        return totalObj[k];
    };

    const renderTableRows = (typeFilter) => {
        const keys = Object.keys(reportData.summary).filter(k => typeFilter ? k.includes(typeFilter) : true).sort();
        if (keys.length === 0 && reportData.isHoliday) {
            return (
                <tr>
                    <td colSpan="13" className="border border-black p-6 text-center text-gray-500">
                        &nbsp;
                    </td>
                </tr>
            );
        }
        return keys.map(classId => {
            const row = reportData.summary[classId];
            if (reportData.isHoliday) {
                return (
                    <tr key={classId}>
                        <td className="border border-black p-1 text-left">{classId}</td>
                        {statKeys.map(k => (
                            <td key={k} className="border border-black p-0.5">
                                {renderStatCell(row, k)}
                            </td>
                        ))}
                    </tr>
                );
            }
            if (row.isInternshipOrDual) {
                return (
                    <tr key={classId}>
                        <td className="border border-black p-1 text-left">{classId}</td>
                        <td className="border border-black p-0.5">{row.totalM}</td>
                        <td className="border border-black p-0.5">{row.totalF}</td>
                        <td className="border border-black p-0.5">{row.totalSum}</td>
                        <td colSpan="9" className="border border-black p-1 text-center font-semibold text-gray-800 bg-gray-50">
                            นักศึกษาระบบทวิภาคี / ออกฝึกประสบการณ์วิชาชีพ
                        </td>
                    </tr>
                );
            }
            return (
                <tr key={classId}>
                    <td className="border border-black p-1 text-left">{classId}</td>
                    {statKeys.map(k => (
                        <td key={k} className="border border-black p-0.5">
                            {row[k]}
                        </td>
                    ))}
                </tr>
            );
        });
    };

    const HolidayDiagonalOverlay = () => (
        <div
            style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                zIndex: 15,
                pointerEvents: 'none',
                overflow: 'hidden'
            }}
        >
            <div
                style={{
                    transform: 'rotate(-24deg)',
                    backgroundColor: 'rgba(255, 255, 255, 0.94)',
                    border: '3px solid #b91c1c',
                    padding: '16px 36px',
                    textAlign: 'center',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
                    borderRadius: '10px',
                    maxWidth: '88%'
                }}
            >
                <div style={{ fontSize: '22px', fontWeight: 'bold', color: '#b91c1c', letterSpacing: '2px' }}>
                    วันหยุด
                </div>
                <div style={{ fontSize: '15px', fontWeight: '700', color: '#0f172a', marginTop: '4px' }}>
                    {reportData.holidayNote}
                </div>
            </div>
        </div>
    );

    return (
        <div className="min-h-screen bg-gray-950 text-white p-6">
            <style jsx global>{`
                @media print {
                    body, html { background: white !important; color: black !important; }
                    .no-print { display: none !important; }
                    @page { size: A4 landscape; margin: 4mm; }
                    #printable-area { width: 100% !important; color: black !important; background: white !important; padding: 0 !important; box-shadow: none !important; }
                    .page-break { break-after: page !important; }
                    .print-table { width: 100% !important; border-collapse: collapse !important; }
                    .print-table th, .print-table td { padding: 4px 4px !important; border: 1px solid black !important; font-size: 11px !important; line-height: 1.2 !important; }
                }
            `}</style>
            
            <div className="no-print">
                <Toaster />
            </div>
            
            <div className="max-w-6xl mx-auto">
                <div className="no-print bg-gray-900 p-6 rounded-3xl mb-8 shadow-xl border border-gray-800">
                    <div className="flex justify-between items-center mb-6">
                        <h1 className="text-xl font-bold flex items-center gap-3">
                            <span className="text-indigo-500">📊</span>
                            รายงานสรุปสถิติประจำวัน
                        </h1>
                        <button onClick={() => router.back()} className="bg-gray-800 px-6 py-2 rounded-xl text-white hover:bg-gray-700 transition">← ย้อนกลับ</button>
                    </div>
                    <div className="flex flex-wrap items-end gap-6">
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-gray-400 font-medium">เลือกวันที่ต้องการดูรายงาน</label>
                            <input type="date" value={selectedDate} onChange={e => setSelectedDate(e.target.value)} className="bg-gray-950 p-3 rounded-xl border border-gray-700 focus:border-indigo-500 outline-none transition" />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-gray-400 font-medium">รูปแบบการแสดงผล</label>
                            <select value={printMode} onChange={e => setPrintMode(e.target.value)} className="bg-gray-950 p-3 rounded-xl border border-gray-700 focus:border-indigo-500 outline-none transition">
                                <option value="merged">รวมหน้าเดียว</option>
                                <option value="separated">แยก ปวช / ปวส</option>
                            </select>
                        </div>
                        <div className="flex items-center gap-3">
                            <button 
                                onClick={generateReport} 
                                disabled={isLoading}
                                className="bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white px-7 py-3 rounded-xl font-bold shadow-lg shadow-indigo-600/30 flex items-center gap-2 transform active:scale-95 transition disabled:opacity-50"
                            >
                                <span>{isLoading ? '⏳ กำลังประมวลผล...' : '🔍 สร้างรายงาน'}</span>
                            </button>
                            <button 
                                onClick={() => window.print()} 
                                className="bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-7 py-3 rounded-xl font-bold shadow-lg shadow-emerald-600/30 flex items-center gap-2 transform active:scale-95 transition"
                            >
                                <span>🖨️ พิมพ์เอกสาร</span>
                            </button>
                        </div>
                    </div>
                </div>

                {reportData && (
                    <div id="printable-area" className="bg-white text-black p-6 shadow-2xl relative overflow-hidden">
                        {printMode === 'merged' ? (
                            <div className="w-full relative">
                                {reportData.isHoliday && <HolidayDiagonalOverlay />}
                                <Header title="สรุปสถิติประจำวัน" />
                                <table className="w-full border-collapse border border-black text-center print-table text-[10px] mb-3">
                                    <thead>
                                        <tr className="bg-gray-200">
                                            <th rowSpan="2" className="border border-black p-1">ระดับชั้น</th>
                                            <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ทั้งหมด</th>
                                            <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่มา</th>
                                            <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่ลา</th>
                                            <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่ขาด</th>
                                        </tr>
                                        <tr className="bg-gray-200">{[1,2,3,4].map((_, i) => <Fragment key={i}><th className="border border-black p-0.5">ช</th><th className="border border-black p-0.5">ญ</th><th className="border border-black p-0.5">รวม</th></Fragment>)}</tr>
                                    </thead>
                                    <tbody>
                                        {renderTableRows('ปวช')}
                                        <tr className="bg-gray-100 font-bold"><td className="border border-black p-1 text-center">รวม ปวช.</td>{statKeys.map(k => <td key={k} className="border border-black p-0.5">{renderTotalCell(reportData.povochorTotal, k)}</td>)}</tr>
                                        {renderTableRows('ปวส')}
                                        <tr className="bg-gray-100 font-bold"><td className="border border-black p-1 text-center">รวม ปวส.</td>{statKeys.map(k => <td key={k} className="border border-black p-0.5">{renderTotalCell(reportData.povosorTotal, k)}</td>)}</tr>
                                        <tr className="bg-green-100 font-bold"><td className="border border-black p-1 text-center">รวมทั้งสิ้น</td>{statKeys.map(k => <td key={k} className="border border-black p-0.5">{renderTotalCell(reportData.grandTotal, k)}</td>)}</tr>
                                    </tbody>
                                </table>
                                <Signatures />
                            </div>
                        ) : (
                            ['ปวช', 'ปวส'].map((type, idx) => (
                                <div key={type} className={`w-full relative ${idx === 0 ? 'page-break' : ''}`}>
                                    {reportData.isHoliday && <HolidayDiagonalOverlay />}
                                    <Header title={`สรุปสถิติประจำวัน (${type})`} />
                                    <table className="w-full border-collapse border border-black text-center print-table text-[10px] mb-3">
                                        <thead>
                                            <tr className="bg-gray-200">
                                                <th rowSpan="2" className="border border-black p-1">ระดับชั้น</th>
                                                <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ทั้งหมด</th>
                                                <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่มา</th>
                                                <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่ลา</th>
                                                <th colSpan="3" className="border border-black p-0.5">จำนวน นศ ที่ขาด</th>
                                            </tr>
                                            <tr className="bg-gray-200">{[1,2,3,4].map((_, i) => <Fragment key={i}><th className="border border-black p-0.5">ช</th><th className="border border-black p-0.5">ญ</th><th className="border border-black p-0.5">รวม</th></Fragment>)}</tr>
                                        </thead>
                                        <tbody>
                                            {renderTableRows(type)}
                                            <tr className="bg-gray-100 font-bold">
                                                <td className="border border-black p-1 text-center">รวม {type}.</td>
                                                {statKeys.map(k => (
                                                    <td key={k} className="border border-black p-0.5">
                                                        {renderTotalCell(type === 'ปวช' ? reportData.povochorTotal : reportData.povosorTotal, k)}
                                                    </td>
                                                ))}
                                            </tr>
                                        </tbody>
                                    </table>
                                    <Signatures />
                                </div>
                            ))
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}