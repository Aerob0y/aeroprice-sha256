/** Every calculation node the engine knows about. */
import type { CalcNode } from "../contracts/node.js";
import type { Table } from "../contracts/table.js";
import { allocatedId, allocatedNode, allocationNode } from "./nodes/allocation.js";
import { ASSET_ROLL, assetRollNode } from "./nodes/assetRoll.js";
import { averagePriceNode } from "./nodes/averagePrice.js";
import { buildingBlocks } from "./nodes/buildingBlocks.js";
import { chargeVolumesNode } from "./nodes/chargeVolumes.js";
import { comparisonNode } from "./nodes/comparison.js";
import { confirmationNode } from "./nodes/confirmation.js";
import { cpiIndexNode } from "./nodes/cpiIndex.js";
import { horizonChecksNode } from "./nodes/horizonChecks.js";
import { inputNodeId, inputNodes } from "./nodes/inputs.js";
import { opexPerPassengerNode, opexShareNode } from "./nodes/opexMeasures.js";
import { OPEX_FORECAST, opexForecastNode } from "./nodes/opexForecast.js";
import { periodsNode } from "./nodes/periods.js";
import { priceBuildUpNode } from "./nodes/priceBuildUp.js";
import { AGREED_PRICES, makePricePathNode, PRICE_PATHS } from "./nodes/pricePath.js";
import { makePricesNode, PAST_PRICES } from "./nodes/prices.js";
import { publishedChargesNode } from "./nodes/publishedCharges.js";
import { residualRabNode } from "./nodes/residualRab.js";
import { makeWashupNode } from "./nodes/washup.js";
import { timegrid } from "./nodes/timegrid.js";
import { volumes } from "./nodes/volumes.js";

/** The fixed starter nodes used by the golden tests. */
export const allNodes: readonly CalcNode[] = [timegrid, volumes];

const has = (t: Table | undefined, ...cols: string[]) => !!t && cols.every((c) => t.columns.some((x) => x.name === c));

/**
 * The nodes for a set of loaded datasets: the time grid, an input node per dataset with facts, the
 * allocation and charge nodes, and the pricing chain where the datasets they need are loaded with the columns they need.
 */
export function modelNodes(datasets: Readonly<Record<string, Table>>): CalcNode[] {
  const nodes: CalcNode[] = [timegrid, ...inputNodes(datasets)];
  // Opex is forecast after its input years when parameters (CPI, priced versions) and passenger traffic are loaded.
  const forecast = has(datasets.opex, "Amount", "Pool") && datasets.opex!.columns.some((c) => c.role === "date") && has(datasets.parameters, "Parameter", "Value") && !!datasets.traffic?.columns.some((c) => c.name === "Passengers" && c.role === "fact");
  if (forecast) nodes.push(opexForecastNode(has(datasets.opex_forecast, "Pool")));
  const opexSource = forecast ? OPEX_FORECAST : inputNodeId("opex");
  if (has(datasets.allocators, "From", "To", "Share")) {
    nodes.push(allocationNode);
    for (const name of Object.keys(datasets).sort()) {
      const t = datasets[name]!;
      if (name !== "allocators" && has(t, "Pool") && t.columns.some((c) => c.role === "date") && t.columns.some((c) => c.role === "fact")) {
        nodes.push(name === "opex" ? allocatedNode(name, opexSource) : allocatedNode(name));
      }
    }
  }
  const charges = has(datasets.charges, "Charge", "Basis") && !!datasets.traffic?.columns.some((c) => c.role === "fact");
  if (charges) nodes.push(chargeVolumesNode);
  // The pricing chain: asset roll-forward, assets allocated, building blocks, prices, then the nodes that check and compare prices.
  const allocation = nodes.includes(allocationNode);
  const pricing = allocation && has(datasets.parameters, "Parameter", "Value") && has(datasets.assets, "Asset ID", "Opening book value") && has(datasets.asset_classes, "Life years") && has(datasets.capex, "Amount", "Commissioning date") && has(datasets.opex, "Amount", "Pool");
  if (pricing) {
    const otherRevenue = nodes.some((n) => n.id === allocatedId("other_revenue"));
    nodes.push(assetRollNode, allocatedNode(ASSET_ROLL, ASSET_ROLL), buildingBlocks(otherRevenue));
    // Locked years: when a past_prices dataset (with a Charge and its facts) is loaded, prices also read it.
    const past = has(datasets[PAST_PRICES], "Charge") && nodes.some((n) => n.id === inputNodeId(PAST_PRICES));
    if (charges) {
      nodes.push(periodsNode, makePricesNode(past), horizonChecksNode(opexSource));
      if (has(datasets.published_charges, "Published charge", "Charge")) nodes.push(publishedChargesNode);
      nodes.push(priceBuildUpNode, confirmationNode);
      // Chart measures (#42, #48): average price per passenger, the CPI index and opex measures.
      nodes.push(averagePriceNode, cpiIndexNode, opexShareNode, opexPerPassengerNode);
      // The price path reads the path targets and typed agreed prices only when those datasets are loaded.
      const loaded = (name: string, col: string) => has(datasets[name], col) && nodes.some((n) => n.id === inputNodeId(name));
      nodes.push(makePricePathNode({ paths: loaded(PRICE_PATHS, "Target"), agreed: loaded(AGREED_PRICES, "Charge") }));
      // Residual RAB: one long path over every pricing period and the asset base it leaves.
      nodes.push(residualRabNode);
      if (has(datasets.versions, "Version", "Parent")) nodes.push(comparisonNode, makeWashupNode(past, otherRevenue));
    }
  }
  return nodes;
}
