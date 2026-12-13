from decimal import Decimal
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from server import (
    TenantFeeCalculation,
    TenantFeeCalculationInput,
    TenantFeeProductMixSnapshot,
    build_ai_input_snapshot,
    calculate_tenant_fee,
)


def empty_snapshot() -> TenantFeeProductMixSnapshot:
    return TenantFeeProductMixSnapshot(
        source="MANUAL",
        rows=[],
        totalQty=0,
        totalRevenue=0,
        totalHpp=0,
        missingRecipeProducts=[],
    )


def default_input(**overrides):
    data = {
        "aovHppSource": "MANUAL",
        "averageOrderValue": 30000,
        "hppRate": 0.4,
        "manualOverrideReason": "Product mix belum tersedia",
        "offeredRent": 1500000,
    }
    data.update(overrides)
    return TenantFeeCalculationInput(**data)


class TenantFeeCalculationTest(unittest.TestCase):
    def test_manual_scenario_matches_review_fixture(self):
        _, _, result, source = calculate_tenant_fee(
            default_input(
                averageOrderValue=25000,
                hppRate=0.3,
                operationalCost=200000,
                targetProfit=500000,
                offeredRent=1500000,
            ),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(source, "MANUAL")
        self.assertEqual(result.potentialAttendance, 2125)
        self.assertEqual(result.buyers, 1487.5)
        self.assertAlmostEqual(result.buyersPerTenant, 99.1667)
        self.assertEqual(result.totalTransactions, 1785)
        self.assertEqual(result.transactionsPerTenant, 119)
        self.assertEqual(result.revenuePerTenant, 2975000)
        self.assertEqual(result.hppAmount, 892500)
        self.assertEqual(result.grossProfit, 2082500)
        self.assertEqual(result.breakEvenRent, 1882500)
        self.assertEqual(result.fairRentDisplay, 1382500)
        self.assertEqual(result.offeredRentProfit, 382500)
        self.assertEqual(result.offerStatus, "PERTIMBANGKAN")

    def test_visitor_budget_conservative(self):
        aov, _, result, _ = calculate_tenant_fee(
            default_input(averageOrderValue=25000, transactionsPerBuyer=1.2, visitorSpendingBudget=50000),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(aov, Decimal("25000"))
        self.assertEqual(result.estimatedSpendPerBuyer, 30000)
        self.assertEqual(result.budgetUtilizationRate, 60)
        self.assertEqual(result.budgetValidationStatus, "KONSERVATIF")

    def test_visitor_budget_realistic_at_100_percent(self):
        _, _, result, _ = calculate_tenant_fee(
            default_input(averageOrderValue=25000, transactionsPerBuyer=1.2, visitorSpendingBudget=30000),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(result.estimatedSpendPerBuyer, 30000)
        self.assertEqual(result.budgetUtilizationRate, 100)
        self.assertEqual(result.budgetValidationStatus, "REALISTIS")

    def test_visitor_budget_over_budget(self):
        _, _, result, _ = calculate_tenant_fee(
            default_input(averageOrderValue=25000, transactionsPerBuyer=1.2, visitorSpendingBudget=25000),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(result.estimatedSpendPerBuyer, 30000)
        self.assertEqual(result.budgetUtilizationRate, 120)
        self.assertEqual(result.budgetValidationStatus, "MELEBIHI_BUDGET")
        self.assertLess(result.budgetVariance, 0)

    def test_empty_visitor_budget_is_not_assessed(self):
        _, _, result, _ = calculate_tenant_fee(
            default_input(averageOrderValue=25000, transactionsPerBuyer=1.2, visitorSpendingBudget=None),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(result.estimatedSpendPerBuyer, 30000)
        self.assertIsNone(result.budgetUtilizationRate)
        self.assertIsNone(result.totalPotentialVisitorBudget)
        self.assertEqual(result.budgetValidationStatus, "BELUM_DINILAI")

    def test_visitor_budget_does_not_replace_aov(self):
        aov, _, result, _ = calculate_tenant_fee(
            default_input(averageOrderValue=25000, transactionsPerBuyer=1.2, visitorSpendingBudget=999999),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(aov, Decimal("25000"))
        self.assertEqual(result.revenuePerTenant, 2975000)
        self.assertEqual(result.totalProjectedEventRevenue, 44625000)

    def test_ai_snapshot_uses_budget_numbers_from_calculation_engine(self):
        aov, hpp_rate, result, source = calculate_tenant_fee(
            default_input(averageOrderValue=25000, hppRate=0.3, transactionsPerBuyer=1.2, visitorSpendingBudget=25000),
            empty_snapshot(),
            Decimal("1"),
        )
        calculation = TenantFeeCalculation(
            id="tfee-test",
            bazarEventId="event-test",
            eventNameSnapshot="Event Test",
            eventDateSnapshot="2026-08-15",
            durationDays=1,
            invitedGuests=2500,
            attendanceRate=0.85,
            purchaseRate=0.7,
            transactionsPerBuyer=1.2,
            tenantCount=15,
            visitorSpendingBudget=25000,
            averageOrderValue=float(aov),
            hppRate=float(hpp_rate),
            aovHppSource=source,
            manualOverrideReason="Product mix belum tersedia",
            operationalCost=500000,
            targetProfit=500000,
            offeredRent=1500000,
            freeConsumptionType="NONE",
            premiumAdjustmentRate=0,
            premiumFacilitiesNotes=None,
            productMixSnapshot=empty_snapshot(),
            derivedResult=result,
            formulaVersion="tenant-fee-v1.2",
            scenarioType="MODERATE",
            notes=None,
            createdBy="test",
            createdAt="2026-08-15T00:00:00+00:00",
            updatedAt="2026-08-15T00:00:00+00:00",
        )

        snapshot = build_ai_input_snapshot(calculation)

        self.assertEqual(snapshot["inputs"]["visitorSpendingBudget"], 25000)
        self.assertEqual(snapshot["derivedResult"]["estimatedSpendPerBuyer"], result.estimatedSpendPerBuyer)
        self.assertEqual(snapshot["derivedResult"]["budgetUtilizationRate"], result.budgetUtilizationRate)
        self.assertEqual(snapshot["derivedResult"]["totalPotentialVisitorBudget"], result.totalPotentialVisitorBudget)
        self.assertEqual(snapshot["derivedResult"]["totalProjectedEventRevenue"], result.totalProjectedEventRevenue)
        self.assertEqual(snapshot["derivedResult"]["budgetValidationStatus"], result.budgetValidationStatus)

    def test_default_tenant_fee_formula_matches_prd(self):
        _, _, result, source = calculate_tenant_fee(default_input(), empty_snapshot(), Decimal("1"))

        self.assertEqual(source, "MANUAL")
        self.assertEqual(result.potentialAttendance, 2125)
        self.assertEqual(result.totalTransactions, 1785)
        self.assertEqual(result.transactionsPerTenant, 119)
        self.assertEqual(result.revenuePerTenant, 3570000)
        self.assertEqual(result.fairRentAnalytical, 1142000)
        self.assertEqual(result.offeredRentProfit, 142000)
        self.assertEqual(result.offerStatus, "PERTIMBANGKAN")

    def test_offer_equal_break_even_is_consider(self):
        _, _, result, _ = calculate_tenant_fee(default_input(offeredRent=1642000), empty_snapshot(), Decimal("1"))

        self.assertEqual(result.offeredRentProfit, 0)
        self.assertEqual(result.offerStatus, "PERTIMBANGKAN")

    def test_offer_status_boundaries(self):
        _, _, fair_result, _ = calculate_tenant_fee(default_input(offeredRent=1142000), empty_snapshot(), Decimal("1"))
        _, _, over_fair_result, _ = calculate_tenant_fee(default_input(offeredRent=1142001), empty_snapshot(), Decimal("1"))
        _, _, over_break_even_result, _ = calculate_tenant_fee(default_input(offeredRent=1642001), empty_snapshot(), Decimal("1"))

        self.assertEqual(fair_result.offerStatus, "LAYAK")
        self.assertEqual(over_fair_result.offerStatus, "PERTIMBANGKAN")
        self.assertEqual(over_break_even_result.offerStatus, "TIDAK_LAYAK")

    def test_premium_does_not_change_break_even(self):
        _, _, base, _ = calculate_tenant_fee(default_input(), empty_snapshot(), Decimal("1"))
        _, _, premium, _ = calculate_tenant_fee(
            default_input(premiumAdjustmentRate=0.1, premiumFacilitiesNotes="Lokasi premium"),
            empty_snapshot(),
            Decimal("1"),
        )

        self.assertEqual(premium.breakEvenRent, base.breakEvenRent)
        self.assertEqual(premium.fairRentDisplay, base.fairRentDisplay)
        self.assertEqual(premium.premiumMaxRent, 1256200)

    def test_negative_fair_rent_displays_zero_and_offer_can_still_be_considered(self):
        _, _, result, _ = calculate_tenant_fee(default_input(targetProfit=3000000, offeredRent=1), empty_snapshot(), Decimal("1"))

        self.assertLess(result.fairRentAnalytical, 0)
        self.assertEqual(result.fairRentDisplay, 0)
        self.assertEqual(result.offerStatus, "PERTIMBANGKAN")

    def test_negative_fair_rent_without_offer_is_not_feasible(self):
        _, _, result, _ = calculate_tenant_fee(default_input(targetProfit=3000000, offeredRent=None), empty_snapshot(), Decimal("1"))

        self.assertLess(result.fairRentAnalytical, 0)
        self.assertEqual(result.fairRentDisplay, 0)
        self.assertEqual(result.offerStatus, "TIDAK_LAYAK")

    def test_premium_adjustment_requires_notes(self):
        with self.assertRaises(Exception):
            calculate_tenant_fee(default_input(premiumAdjustmentRate=0.1), empty_snapshot(), Decimal("1"))

    def test_ai_output_schema_has_no_whatsapp_text(self):
        from server import TenantFeeAiOutput

        schema_text = str(TenantFeeAiOutput.model_json_schema())
        self.assertNotIn("whatsapp", schema_text.lower())


if __name__ == "__main__":
    unittest.main()
