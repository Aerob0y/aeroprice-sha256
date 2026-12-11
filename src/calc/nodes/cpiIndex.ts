/**
 * CPI index (spec CALC-CPI). Node "cpi_index": for every priced version and model year, the price level
 * relative to the first model year:
 *
 *   Index = 1 in the first model year; each later year, the previous year's index x (1 + that year's CPI)
 *
 * CPI is the parameter "CPI" (a dated row wins over the undated one; after the last dated row it is held,
 * CALC-PAR-002). From the first later year with no CPI the index is blank. Dividing a nominal value by the index gives it in first-year dollars.
 */
import type { CalcNode } from "../../contracts/node.js";
import type { Table } from "../../contracts/table.js";
import { Decimal } from "../decimal.js";
import { parameterLookup } from "../parameters.js";
import { inputNodeId } from "./inputs.js";

export const CPI_INDEX = "cpi_index";

export const cpiIndexNode: CalcNode = {
  id: CPI_INDEX,
  version: 1,
  reads: { datasets: [], settings: [], nodes: [inputNodeId("parameters"), "timegrid"] },
  run({ nodes }) {
    const params = parameterLookup(nodes[inputNodeId("parameters")]!);
    const fys = nodes.timegrid!.rows.map((r) => String(r.fy));
    const rows: Table["rows"] = [];
    for (const version of params.versions) {
      let index: Decimal | null = new Decimal(1);
      fys.forEach((fy, i) => {
        const cpi = params.get(version, fy, "CPI");
        if (i > 0) index = index && cpi ? index.times(cpi.plus(1)) : null;
        rows.push({ Version: version, FY: fy, CPI: cpi ? cpi.toString() : null, "CPI index": index ? index.toString() : null });
      });
    }
    return {
      name: CPI_INDEX,
      columns: [
        { name: "Version", role: "dimension", type: "string" },
        { name: "FY", role: "dimension", type: "string" },
        { name: "CPI", role: "fact", type: "decimal", unit: "rate" },
        { name: "CPI index", role: "fact", type: "decimal", unit: "index" },
      ],
      rows,
    };
  },
};
