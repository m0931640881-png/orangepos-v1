import { useMemo, useState } from "react";
import { Linking, Share, Text, TextInput, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { FeedbackPressable } from "@/components/pos/FeedbackPressable";
import { calculatePayroll, formatPayrollEmail, formatPayrollSlip } from "@/lib/pos/payroll";
import { sendRawBytesToBridge } from "@/lib/pos/send-raw-printer-bytes";
import type { AttendanceRecord, Employee, PrinterProfile } from "@/lib/pos/types";

const orange = "#F15A24";
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
const parse = (value: string) => { const [y,m,d]=value.split("-").map(Number); return new Date(y,(m||1)-1,d||1); };
const money = (n: number) => `$${Math.round(n).toLocaleString("zh-TW")}`;
export function PayrollCalculator({ employees, attendanceRecords, printerProfiles, merchantName }: { employees: Employee[]; attendanceRecords: AttendanceRecord[]; printerProfiles: PrinterProfile[]; merchantName: string }) {
  const today = new Date(); const first = new Date(today.getFullYear(),today.getMonth(),1);
  const [start,setStart]=useState(iso(first)); const [end,setEnd]=useState(iso(today)); const [employeeId,setEmployeeId]=useState(employees.find(e=>e.active!==false)?.id??"");
  const [bonus,setBonus]=useState("0"); const [deduction,setDeduction]=useState("0"); const [note,setNote]=useState(""); const [recipient,setRecipient]=useState<string|undefined>(undefined); const [notice,setNotice]=useState(""); const [busy,setBusy]=useState(false); const [printerId,setPrinterId]=useState(printerProfiles.find(p=>p.enabled!==false&&p.mode==="escpos"&&p.paperWidth===80)?.id??"");
  const employee=employees.find(e=>e.id===employeeId&&e.active!==false);
  const summary=useMemo(()=>employee?calculatePayroll(employee,attendanceRecords,parse(start),parse(end),{bonus:Number(bonus)||0,deduction:Number(deduction)||0,note}):null,[employee,attendanceRecords,start,end,bonus,deduction,note]);
  const monthPreset=(offset:number)=>{const now=new Date();const firstDay=new Date(now.getFullYear(),now.getMonth()+offset,1);const lastDay=offset===0?now:new Date(now.getFullYear(),now.getMonth()+offset+1,0);setStart(iso(firstDay));setEnd(iso(lastDay));};
  const print=async()=>{if(!summary)return;const printer=printerProfiles.find(p=>p.id===printerId&&p.enabled!==false&&p.mode==="escpos"&&p.paperWidth===80);if(!printer){setNotice("請選擇已啟用的 80mm ESC/POS 出單機。");return;}setBusy(true);try{const result=await sendRawBytesToBridge(printer,formatPayrollSlip(summary,merchantName));setNotice(result?.message??"薪資單列印工作已送出。");}catch(e){setNotice(e instanceof Error?e.message:"薪資單列印失敗。");}finally{setBusy(false);}};
  const email=async()=>{if(!summary)return;const to=(recipient??employee?.email??"").trim();if(!to){setNotice("請輸入收件人 Email。");return;}const {subject,body}=formatPayrollEmail(summary,merchantName);const url=`mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;try{await Linking.openURL(url);setNotice("已開啟郵件草稿，請確認後寄出。");}catch{try{await Clipboard.setStringAsync(body);await Share.share({title:subject,message:body});setNotice("薪資明細已複製並開啟系統分享。");}catch(e){setNotice(e instanceof Error?e.message:"無法開啟郵件或系統分享。");}}};
  const escposPrinters=printerProfiles.filter(p=>p.enabled!==false&&p.mode==="escpos"&&p.paperWidth===80);
  return <View style={{gap:9,padding:11,borderWidth:1,borderColor:"#E2DED7",borderRadius:11,backgroundColor:"white"}}>
    <Text style={{fontWeight:"900",color:"#292724"}}>薪資計算</Text>
    <View style={{flexDirection:"row",gap:6}}>{[{label:"本月",offset:0},{label:"上個月",offset:-1}].map(x=><FeedbackPressable key={x.label} onPress={()=>monthPreset(x.offset)} style={{padding:9,backgroundColor:"#FFF0E8",borderRadius:8}}><Text style={{color:orange,fontWeight:"800"}}>{x.label}</Text></FeedbackPressable>)}</View>
    <Text style={{color:"#8A8580",fontSize:11}}>自訂起訖日期（YYYY-MM-DD）</Text><View style={{flexDirection:"row",gap:6}}><TextInput value={start} onChangeText={setStart} style={{flex:1,borderWidth:1,borderColor:"#E2DED7",padding:8,borderRadius:7}}/><TextInput value={end} onChangeText={setEnd} style={{flex:1,borderWidth:1,borderColor:"#E2DED7",padding:8,borderRadius:7}}/></View>
    <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>{employees.filter(e=>e.active!==false).map(e=><FeedbackPressable key={e.id} onPress={()=>setEmployeeId(e.id)} style={{padding:8,borderRadius:8,backgroundColor:e.id===employeeId?"#FFF0E8":"#F4F2EF"}}><Text style={{color:e.id===employeeId?orange:"#292724",fontWeight:"700"}}>{e.name}</Text></FeedbackPressable>)}</View>
    {summary&&<><View style={{padding:10,backgroundColor:"#FFF7F2",borderRadius:9,gap:4}}><Text>{summary.employee.name}（{summary.employee.employeeNumber}）</Text><Text>出勤天數：{summary.attendanceDays} 天　總工時：{summary.totalHours.toFixed(1)} 小時</Text><Text>基本薪資：{money(summary.basePay)}</Text><Text>實發薪資總額：{money(summary.netPay)}</Text></View>
    {summary.days.map(d=><Text key={d.date} style={{fontSize:11,color:"#555"}}>{d.date}　{d.clockIns.join("、")}–{d.clockOuts.join("、")}　{d.hours.toFixed(1)} 小時</Text>)}
    <TextInput keyboardType="decimal-pad" value={bonus} onChangeText={setBonus} placeholder="＋加班費／獎金" style={{borderWidth:1,borderColor:"#E2DED7",padding:9,borderRadius:7}}/><TextInput keyboardType="decimal-pad" value={deduction} onChangeText={setDeduction} placeholder="－請假／其他扣款" style={{borderWidth:1,borderColor:"#E2DED7",padding:9,borderRadius:7}}/><TextInput value={note} onChangeText={setNote} placeholder="薪資備註" style={{borderWidth:1,borderColor:"#E2DED7",padding:9,borderRadius:7}}/>
    {escposPrinters.length>0&&<View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>{escposPrinters.map(p=><FeedbackPressable key={p.id} onPress={()=>setPrinterId(p.id)} style={{padding:8,borderRadius:8,backgroundColor:printerId===p.id?"#FFF0E8":"#F4F2EF"}}><Text>{p.name}{printerId===p.id?" ✓":""}</Text></FeedbackPressable>)}</View>}
    <FeedbackPressable disabled={busy} onPress={()=>void print()} style={{padding:12,alignItems:"center",backgroundColor:orange,borderRadius:8}}><Text style={{color:"white",fontWeight:"900"}}>{busy?"列印中…":"列印薪資單"}</Text></FeedbackPressable>
    <TextInput value={recipient??employee?.email??""} onChangeText={setRecipient} keyboardType="email-address" autoCapitalize="none" placeholder="員工 Email／收件人" style={{borderWidth:1,borderColor:"#E2DED7",padding:9,borderRadius:7}}/>
    <FeedbackPressable onPress={()=>void email()} style={{padding:12,alignItems:"center",backgroundColor:"#EAF5EF",borderRadius:8}}><Text style={{fontWeight:"900",color:"#3B8D65"}}>發送 Email</Text></FeedbackPressable></>}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:orange,fontSize:12}}>{notice}</Text>}
  </View>;
}
