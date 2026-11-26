import { describe, expect, it } from "vitest";
import { buildEscposCashDrawerPulse, getCashDrawerProtocol, shouldOpenCashDrawerAfterReceipt } from "../lib/pos/cash-drawer";
import type { PrinterDevice } from "../lib/pos/types";
const device = (patch: Partial<PrinterDevice> = {}): PrinterDevice => ({ id:"p",name:"Printer",brand:"EPSON",model:"TM-m30",paperWidth:"80",connection:"network",protocol:"epos",address:"192.168.1.10",port:9100,...patch });
describe("cash drawer pulse",()=>{
 it("builds ESC/POS pulse with drawer_1 and validates timing",()=>{expect([...buildEscposCashDrawerPulse()]).toEqual([0x1b,0x70,0,25,250]);expect(()=>buildEscposCashDrawerPulse("drawer_1",256)).toThrow(RangeError);});
 it("allows only confirmed Epson ePOS over network or ESC/POS on supported transports",()=>{expect(getCashDrawerProtocol(device())).toBe("epos");expect(getCashDrawerProtocol(device({brand:"Other",protocol:"epos"}))).toBe("unsupported");expect(getCashDrawerProtocol(device({protocol:"escpos",connection:"bluetooth"}))).toBe("escpos");expect(getCashDrawerProtocol(device({protocol:"tspl"}))).toBe("unsupported");});
 it("opens only when receipt printing is enabled and sent successfully",()=>{expect(shouldOpenCashDrawerAfterReceipt(true,true)).toBe(true);expect(shouldOpenCashDrawerAfterReceipt(false,true)).toBe(false);expect(shouldOpenCashDrawerAfterReceipt(true,false)).toBe(false);});
});
