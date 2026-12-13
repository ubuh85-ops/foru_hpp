from contextlib import contextmanager
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import logging
import os
from pathlib import Path
import json
from typing import Any, Dict, List, Literal, Optional
from uuid import uuid4

from dotenv import load_dotenv
from fastapi import APIRouter, FastAPI, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Column, DateTime, Float, ForeignKey, Numeric, String, create_engine, select, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session, declarative_base, sessionmaker
from starlette.middleware.cors import CORSMiddleware


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg://postgres:postgres@localhost:5432/foru_hpp",
)

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()

Outlet = str
BazarStatus = Literal["planning", "completed"]
FreeConsumptionType = Literal["NONE", "WATER", "SNACK", "MEAL"]
TenantFeeScenarioType = Literal["CONSERVATIVE", "MODERATE", "OPTIMISTIC", "CUSTOM"]
TenantFeeOfferStatus = Literal["LAYAK", "PERTIMBANGKAN", "TIDAK_LAYAK", "NO_OFFER"]
TenantFeeBudgetValidationStatus = Literal["KONSERVATIF", "REALISTIS", "MELEBIHI_BUDGET", "BELUM_DINILAI"]
AiAnalysisStatus = Literal["PENDING", "SUCCEEDED", "FAILED"]

TENANT_FEE_FORMULA_VERSION = "tenant-fee-v1.2"
TENANT_FEE_AI_PROMPT_VERSION = "tenant-fee-ai-v1"


class IngredientTable(Base):
    __tablename__ = "ingredients"

    id = Column(String, primary_key=True)
    nama = Column(String, nullable=False)
    kategori = Column(String, nullable=False, default="")
    supplier = Column(String, nullable=False, default="")
    satuan_beli = Column(String, nullable=False)
    jumlah_beli = Column(Float, nullable=False)
    harga_beli = Column(Float, nullable=False)
    satuan_pakai = Column(String, nullable=False)
    nilai_konversi = Column(Float, nullable=False)
    outlet = Column(String, nullable=False, default="")


class ProductTable(Base):
    __tablename__ = "products"

    id = Column(String, primary_key=True)
    nama = Column(String, nullable=False)
    kategori = Column(String, nullable=False, default="")
    prices = Column(JSONB, nullable=False, default=dict)
    image_url = Column(String, nullable=True)


class RecipeTable(Base):
    __tablename__ = "recipes"

    product_id = Column(String, primary_key=True)
    items = Column(JSONB, nullable=False, default=list)


class OverheadTable(Base):
    __tablename__ = "overheads"

    outlet = Column(String, primary_key=True)
    sewa = Column(Float, nullable=False, default=0)
    gaji = Column(Float, nullable=False, default=0)
    listrik = Column(Float, nullable=False, default=0)
    air = Column(Float, nullable=False, default=0)
    internet = Column(Float, nullable=False, default=0)
    marketing = Column(Float, nullable=False, default=0)
    lain = Column(Float, nullable=False, default=0)
    target_sales_per_month = Column(Float, nullable=False, default=1)
    data = Column(JSONB, nullable=True)


class SettingTable(Base):
    __tablename__ = "settings"

    key = Column(String, primary_key=True)
    value = Column(JSONB, nullable=False, default=dict)


class GlobalOperationalCostTable(Base):
    __tablename__ = "global_operational_costs"

    id = Column(String, primary_key=True)
    name = Column(String, nullable=False, default="")
    data = Column(JSONB, nullable=False, default=dict)


class BazarEventTable(Base):
    __tablename__ = "bazar_events"

    id = Column(String, primary_key=True)
    nama = Column(String, nullable=False)
    lokasi = Column(String, nullable=False, default="")
    tanggal = Column(String, nullable=False)
    durasi_hari = Column(Float, nullable=False, default=1)
    target_pengunjung = Column(Float, nullable=False, default=0)
    jam_operasional = Column(String, nullable=False, default="")
    outlet = Column(String, nullable=False)
    costs = Column(JSONB, nullable=False, default=dict)
    scenarios = Column(JSONB, nullable=False, default=dict)
    product_mix = Column(JSONB, nullable=False, default=list)
    target_profit = Column(Float, nullable=False, default=0)
    conversion_rates = Column(JSONB, nullable=False, default=dict)
    status = Column(String, nullable=False, default="planning")
    actual_revenue = Column(Float, nullable=True)
    actual_cost = Column(Float, nullable=True)


class TenantFeeCalculationTable(Base):
    __tablename__ = "tenant_fee_calculations"

    id = Column(String, primary_key=True)
    bazar_event_id = Column(String, ForeignKey("bazar_events.id", ondelete="CASCADE"), nullable=False, index=True)
    event_name_snapshot = Column(String, nullable=False)
    event_date_snapshot = Column(String, nullable=True)
    duration_days = Column(Numeric(12, 4), nullable=False, default=1)
    invited_guests = Column(Numeric(18, 4), nullable=False)
    attendance_rate = Column(Numeric(12, 6), nullable=False)
    purchase_rate = Column(Numeric(12, 6), nullable=False)
    transactions_per_buyer = Column(Numeric(12, 6), nullable=False)
    tenant_count = Column(Numeric(18, 4), nullable=False)
    visitor_spending_budget = Column(Numeric(18, 4), nullable=True)
    average_order_value = Column(Numeric(18, 4), nullable=False)
    hpp_rate = Column(Numeric(12, 6), nullable=False)
    aov_hpp_source = Column(String, nullable=False, default="PRODUCT_MIX")
    manual_override_reason = Column(String, nullable=True)
    operational_cost = Column(Numeric(18, 4), nullable=False)
    target_profit = Column(Numeric(18, 4), nullable=False)
    offered_rent = Column(Numeric(18, 4), nullable=True)
    free_consumption_type = Column(String, nullable=False, default="NONE")
    premium_adjustment_rate = Column(Numeric(12, 6), nullable=False, default=0)
    premium_facilities_notes = Column(String, nullable=True)
    product_mix_snapshot = Column(JSONB, nullable=False, default=dict)
    derived_result = Column(JSONB, nullable=False, default=dict)
    formula_version = Column(String, nullable=False, default=TENANT_FEE_FORMULA_VERSION)
    scenario_type = Column(String, nullable=False, default="MODERATE")
    notes = Column(String, nullable=True)
    created_by = Column(String, nullable=False, default="local-user")
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class TenantFeeAiAnalysisTable(Base):
    __tablename__ = "tenant_fee_ai_analyses"

    id = Column(String, primary_key=True)
    tenant_fee_calculation_id = Column(String, ForeignKey("tenant_fee_calculations.id", ondelete="CASCADE"), nullable=False, index=True)
    input_snapshot = Column(JSONB, nullable=False, default=dict)
    output_json = Column(JSONB, nullable=True)
    model = Column(String, nullable=False, default="")
    prompt_version = Column(String, nullable=False, default=TENANT_FEE_AI_PROMPT_VERSION)
    provider_response_id = Column(String, nullable=True)
    usage_json = Column(JSONB, nullable=True)
    status = Column(String, nullable=False, default="PENDING")
    error_code = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class Ingredient(BaseModel):
    id: str
    nama: str
    kategori: str
    supplier: str
    satuanBeli: str
    jumlahBeli: float
    hargaBeli: float
    satuanPakai: str
    nilaiKonversi: float
    outlet: Outlet


class ProductOutletPricing(BaseModel):
    available: bool
    hargaJual: float
    targetFoodCost: float
    targetMargin: float


class Product(BaseModel):
    id: str
    nama: str
    kategori: str
    prices: Dict[str, ProductOutletPricing]
    imageUrl: Optional[str] = None


class RecipeItem(BaseModel):
    ingredientId: str
    qty: float
    type: Optional[Literal["ingredient", "product"]] = None


class Recipe(BaseModel):
    productId: str
    items: List[RecipeItem]


class Overhead(BaseModel):
    sewa: float
    gaji: float
    listrik: float
    air: float
    internet: float
    marketing: float
    lain: float
    targetSalesPerMonth: float
    outlet: Outlet
    costs: Optional[List[Dict[str, Any]]] = None
    allocationMethod: Optional[str] = None
    roundPriceTo: Optional[float] = None
    pricingProfile: Optional[str] = None
    customTargetFoodCost: Optional[float] = None
    manualOverheadPerProduct: Optional[float] = None
    projectedRevenue: Optional[float] = None
    targetMonthlyProfit: Optional[float] = None
    totalInitialInvestment: Optional[float] = None
    userTargetRevenue: Optional[float] = None


class BazarCosts(BaseModel):
    sewa: float
    deposit: float
    listrik: float
    transportasi: float
    parkir: float
    gajiStaff: float
    freelancer: float
    promosi: float
    dekorasi: float
    banner: float
    perlengkapan: float
    lainnya: float


class BazarScenarioInput(BaseModel):
    txPerDay: float
    avgSpending: float


class BazarProductMixItem(BaseModel):
    productId: str
    qty: float


class BazarEvent(BaseModel):
    id: str
    nama: str
    lokasi: str
    tanggal: str
    durasiHari: float
    targetPengunjung: float
    jamOperasional: str
    outlet: Outlet
    costs: BazarCosts
    scenarios: Dict[str, BazarScenarioInput]
    productMix: List[BazarProductMixItem]
    targetProfit: float
    conversionRates: Dict[str, float]
    status: BazarStatus
    actualRevenue: Optional[float] = None
    actualCost: Optional[float] = None


class TenantFeeProductMixSnapshotRow(BaseModel):
    productId: str
    nama: str
    qty: float
    hargaJual: float
    hppPerUnit: float
    totalRevenue: float
    totalHpp: float


class TenantFeeProductMixSnapshot(BaseModel):
    source: Literal["PRODUCT_MIX", "MANUAL"]
    rows: List[TenantFeeProductMixSnapshotRow]
    totalQty: float
    totalRevenue: float
    totalHpp: float
    missingRecipeProducts: List[str] = []


class TenantFeeDerivedResult(BaseModel):
    potentialAttendance: float
    buyers: float
    buyersPerTenant: float
    totalTransactions: float
    transactionsPerTenant: float
    estimatedSpendPerBuyer: float = 0
    budgetUtilizationRate: Optional[float] = None
    totalPotentialVisitorBudget: Optional[float] = None
    totalProjectedEventRevenue: float = 0
    budgetVariance: Optional[float] = None
    budgetValidationStatus: TenantFeeBudgetValidationStatus = "BELUM_DINILAI"
    revenuePerTenant: float
    hppAmount: float
    grossProfit: float
    breakEvenRent: float
    fairRentAnalytical: float
    fairRentDisplay: float
    conservativeRentLow: float
    conservativeRentHigh: float
    fairRentLow: float
    fairRentHigh: float
    premiumMaxRent: float
    offeredRentProfit: Optional[float] = None
    offerStatus: TenantFeeOfferStatus
    averageTransactionsPerDay: float
    averageRevenuePerDay: float
    rounded: Dict[str, float]


class TenantFeeCalculationInput(BaseModel):
    id: Optional[str] = None
    invitedGuests: float = Field(default=2500, gt=0)
    attendanceRate: float = Field(default=0.85, ge=0, le=1)
    purchaseRate: float = Field(default=0.7, ge=0, le=1)
    transactionsPerBuyer: float = Field(default=1.2, ge=0, le=10)
    tenantCount: float = Field(default=15, gt=0)
    visitorSpendingBudget: Optional[float] = Field(default=None, ge=0)
    averageOrderValue: Optional[float] = Field(default=None, gt=0)
    hppRate: Optional[float] = Field(default=None, ge=0, le=1)
    aovHppSource: Literal["PRODUCT_MIX", "MANUAL"] = "PRODUCT_MIX"
    manualOverrideReason: Optional[str] = None
    operationalCost: float = Field(default=500000, ge=0)
    targetProfit: float = Field(default=500000, ge=0)
    offeredRent: Optional[float] = Field(default=None, ge=0)
    freeConsumptionType: FreeConsumptionType = "NONE"
    premiumAdjustmentRate: float = Field(default=0, ge=0, le=0.1)
    premiumFacilitiesNotes: Optional[str] = None
    scenarioType: TenantFeeScenarioType = "MODERATE"
    notes: Optional[str] = None

    @field_validator("manualOverrideReason", "premiumFacilitiesNotes", "notes")
    @classmethod
    def clean_text(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class TenantFeeCalculation(BaseModel):
    id: str
    bazarEventId: str
    eventNameSnapshot: str
    eventDateSnapshot: Optional[str] = None
    durationDays: float
    invitedGuests: float
    attendanceRate: float
    purchaseRate: float
    transactionsPerBuyer: float
    tenantCount: float
    visitorSpendingBudget: Optional[float] = None
    averageOrderValue: float
    hppRate: float
    aovHppSource: Literal["PRODUCT_MIX", "MANUAL"]
    manualOverrideReason: Optional[str] = None
    operationalCost: float
    targetProfit: float
    offeredRent: Optional[float] = None
    freeConsumptionType: FreeConsumptionType
    premiumAdjustmentRate: float
    premiumFacilitiesNotes: Optional[str] = None
    productMixSnapshot: TenantFeeProductMixSnapshot
    derivedResult: TenantFeeDerivedResult
    formulaVersion: str
    scenarioType: TenantFeeScenarioType
    notes: Optional[str] = None
    createdBy: str
    createdAt: str
    updatedAt: str


class AiRisk(BaseModel):
    title: str
    severity: Literal["LOW", "MEDIUM", "HIGH"]
    mitigation: str


class TenantFeeAiOutput(BaseModel):
    summary: str
    recommendation: Literal["PROCEED", "NEGOTIATE", "REJECT"]
    keyFactors: List[str] = Field(min_length=2, max_length=5)
    risks: List[AiRisk]
    negotiationPoints: List[str]
    disclaimer: str


class TenantFeeAiAnalysis(BaseModel):
    id: str
    tenantFeeCalculationId: str
    inputSnapshot: Dict[str, Any]
    outputJson: Optional[TenantFeeAiOutput] = None
    model: str
    promptVersion: str
    providerResponseId: Optional[str] = None
    usageJson: Optional[Dict[str, Any]] = None
    status: AiAnalysisStatus
    errorCode: Optional[str] = None
    errorMessage: Optional[str] = None
    calculationFingerprint: Optional[str] = None
    createdAt: str
    updatedAt: str


def price_map(entries: List[tuple[str, float, float, float]]) -> Dict[str, Dict[str, Any]]:
    return {
        outlet: {
            "available": True,
            "hargaJual": harga,
            "targetFoodCost": target_fc,
            "targetMargin": target_margin,
        }
        for outlet, harga, target_fc, target_margin in entries
    }


def default_bazar_costs() -> Dict[str, float]:
    return {
        "sewa": 0,
        "deposit": 0,
        "listrik": 0,
        "transportasi": 0,
        "parkir": 0,
        "gajiStaff": 0,
        "freelancer": 0,
        "promosi": 0,
        "dekorasi": 0,
        "banner": 0,
        "perlengkapan": 0,
        "lainnya": 0,
    }


def ingredient_to_row(item: Ingredient) -> IngredientTable:
    return IngredientTable(
        id=item.id,
        nama=item.nama,
        kategori=item.kategori,
        supplier=item.supplier,
        satuan_beli=item.satuanBeli,
        jumlah_beli=item.jumlahBeli,
        harga_beli=item.hargaBeli,
        satuan_pakai=item.satuanPakai,
        nilai_konversi=item.nilaiKonversi,
        outlet=item.outlet,
    )


def row_to_ingredient(row: IngredientTable) -> Ingredient:
    return Ingredient(
        id=row.id,
        nama=row.nama,
        kategori=row.kategori,
        supplier=row.supplier,
        satuanBeli=row.satuan_beli,
        jumlahBeli=row.jumlah_beli,
        hargaBeli=row.harga_beli,
        satuanPakai=row.satuan_pakai,
        nilaiKonversi=row.nilai_konversi,
        outlet=row.outlet,
    )


def product_to_row(item: Product) -> ProductTable:
    return ProductTable(
        id=item.id,
        nama=item.nama,
        kategori=item.kategori,
        prices={k: v.model_dump() for k, v in item.prices.items()},
        image_url=item.imageUrl,
    )


def row_to_product(row: ProductTable) -> Product:
    return Product(id=row.id, nama=row.nama, kategori=row.kategori, prices=row.prices or {}, imageUrl=row.image_url)


def recipe_to_row(item: Recipe) -> RecipeTable:
    return RecipeTable(product_id=item.productId, items=[i.model_dump() for i in item.items])


def row_to_recipe(row: RecipeTable) -> Recipe:
    return Recipe(productId=row.product_id, items=row.items or [])


def overhead_to_row(item: Overhead) -> OverheadTable:
    return OverheadTable(
        outlet=item.outlet,
        sewa=item.sewa,
        gaji=item.gaji,
        listrik=item.listrik,
        air=item.air,
        internet=item.internet,
        marketing=item.marketing,
        lain=item.lain,
        target_sales_per_month=item.targetSalesPerMonth,
        data=item.model_dump(),
    )


def row_to_overhead(row: OverheadTable) -> Overhead:
    if row.data:
        return Overhead.model_validate(row.data)
    return Overhead(
        outlet=row.outlet,
        sewa=row.sewa,
        gaji=row.gaji,
        listrik=row.listrik,
        air=row.air,
        internet=row.internet,
        marketing=row.marketing,
        lain=row.lain,
        targetSalesPerMonth=row.target_sales_per_month,
    )


def event_to_row(item: BazarEvent) -> BazarEventTable:
    return BazarEventTable(
        id=item.id,
        nama=item.nama,
        lokasi=item.lokasi,
        tanggal=item.tanggal,
        durasi_hari=item.durasiHari,
        target_pengunjung=item.targetPengunjung,
        jam_operasional=item.jamOperasional,
        outlet=item.outlet,
        costs=item.costs.model_dump(),
        scenarios={k: v.model_dump() for k, v in item.scenarios.items()},
        product_mix=[i.model_dump() for i in item.productMix],
        target_profit=item.targetProfit,
        conversion_rates=item.conversionRates,
        status=item.status,
        actual_revenue=item.actualRevenue,
        actual_cost=item.actualCost,
    )


def row_to_event(row: BazarEventTable) -> BazarEvent:
    return BazarEvent(
        id=row.id,
        nama=row.nama,
        lokasi=row.lokasi,
        tanggal=row.tanggal,
        durasiHari=row.durasi_hari,
        targetPengunjung=row.target_pengunjung,
        jamOperasional=row.jam_operasional,
        outlet=row.outlet,
        costs=row.costs or default_bazar_costs(),
        scenarios=row.scenarios or {},
        productMix=row.product_mix or [],
        targetProfit=row.target_profit,
        conversionRates=row.conversion_rates or {},
        status=row.status,
        actualRevenue=row.actual_revenue,
        actualCost=row.actual_cost,
    )


def dec(value: Any, default: str = "0") -> Decimal:
    if value is None or value == "":
        return Decimal(default)
    return Decimal(str(value))


def money(value: Decimal) -> float:
    return float(value)


def round_to(value: Decimal, step: Decimal) -> Decimal:
    if step <= 0:
        return value
    return (value / step).quantize(Decimal("1"), rounding=ROUND_HALF_UP) * step


def decimal_result(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))


def row_to_tenant_fee(row: TenantFeeCalculationTable) -> TenantFeeCalculation:
    return TenantFeeCalculation(
        id=row.id,
        bazarEventId=row.bazar_event_id,
        eventNameSnapshot=row.event_name_snapshot,
        eventDateSnapshot=row.event_date_snapshot,
        durationDays=money(dec(row.duration_days)),
        invitedGuests=money(dec(row.invited_guests)),
        attendanceRate=money(dec(row.attendance_rate)),
        purchaseRate=money(dec(row.purchase_rate)),
        transactionsPerBuyer=money(dec(row.transactions_per_buyer)),
        tenantCount=money(dec(row.tenant_count)),
        visitorSpendingBudget=money(dec(row.visitor_spending_budget)) if row.visitor_spending_budget is not None else None,
        averageOrderValue=money(dec(row.average_order_value)),
        hppRate=money(dec(row.hpp_rate)),
        aovHppSource=row.aov_hpp_source,
        manualOverrideReason=row.manual_override_reason,
        operationalCost=money(dec(row.operational_cost)),
        targetProfit=money(dec(row.target_profit)),
        offeredRent=money(dec(row.offered_rent)) if row.offered_rent is not None else None,
        freeConsumptionType=row.free_consumption_type,
        premiumAdjustmentRate=money(dec(row.premium_adjustment_rate)),
        premiumFacilitiesNotes=row.premium_facilities_notes,
        productMixSnapshot=TenantFeeProductMixSnapshot.model_validate(row.product_mix_snapshot),
        derivedResult=TenantFeeDerivedResult.model_validate(row.derived_result),
        formulaVersion=row.formula_version,
        scenarioType=row.scenario_type,
        notes=row.notes,
        createdBy=row.created_by,
        createdAt=row.created_at.isoformat(),
        updatedAt=row.updated_at.isoformat(),
    )


def row_to_ai_analysis(row: TenantFeeAiAnalysisTable) -> TenantFeeAiAnalysis:
    snapshot = row.input_snapshot or {}
    return TenantFeeAiAnalysis(
        id=row.id,
        tenantFeeCalculationId=row.tenant_fee_calculation_id,
        inputSnapshot=snapshot,
        outputJson=TenantFeeAiOutput.model_validate(row.output_json) if row.output_json else None,
        model=row.model,
        promptVersion=row.prompt_version,
        providerResponseId=row.provider_response_id,
        usageJson=row.usage_json,
        status=row.status,
        errorCode=row.error_code,
        errorMessage=ai_analysis_error_message(row.error_code),
        calculationFingerprint=snapshot.get("calculationFingerprint") if isinstance(snapshot, dict) else None,
        createdAt=row.created_at.isoformat(),
        updatedAt=row.updated_at.isoformat(),
    )


def ai_analysis_error_message(error_code: Optional[str]) -> Optional[str]:
    if not error_code:
        return None
    if error_code == "AI_DISABLED_OR_MISSING_KEY":
        return "AI Analysis belum aktif di backend. Set OPENAI_AI_ANALYSIS_ENABLED=true dan OPENAI_API_KEY di file .env backend.";
    if error_code == "AI_SCHEMA_INVALID":
        return "Respons AI tidak sesuai format yang dibutuhkan aplikasi.";
    if error_code.startswith("OPENAI_HTTP_401"):
        return "API key OpenAI tidak valid atau sudah tidak aktif.";
    if error_code.startswith("OPENAI_HTTP_429"):
        return "Limit/rate limit OpenAI tercapai. Coba lagi nanti atau cek billing.";
    if error_code.startswith("OPENAI_HTTP_5"):
        return "Server OpenAI sedang bermasalah. Coba lagi nanti.";
    if error_code == "OPENAI_REQUEST_FAILED":
        return "Request ke OpenAI gagal. Cek koneksi backend, API key, model, dan billing.";
    return f"AI gagal: {error_code}"


def product_unit_hpp(product_id: str, recipes: Dict[str, RecipeTable], ingredients: Dict[str, IngredientTable], products: Dict[str, ProductTable], visited: Optional[set[str]] = None) -> tuple[Decimal, bool]:
    visited = visited or set()
    if product_id in visited:
        return Decimal("0"), True
    visited.add(product_id)
    recipe = recipes.get(product_id)
    if not recipe or not recipe.items:
        return Decimal("0"), False

    total = Decimal("0")
    complete = True
    for item in recipe.items or []:
        qty = dec(item.get("qty"))
        item_type = item.get("type") or "ingredient"
        ref_id = str(item.get("ingredientId") or "")
        if item_type == "product":
            if ref_id not in products:
                complete = False
                continue
            child_hpp, child_complete = product_unit_hpp(ref_id, recipes, ingredients, products, set(visited))
            total += child_hpp * qty
            complete = complete and child_complete
            continue
        ingredient = ingredients.get(ref_id)
        if not ingredient or ingredient.nilai_konversi <= 0:
            complete = False
            continue
        cost_per_unit = dec(ingredient.harga_beli) / dec(ingredient.nilai_konversi, "1")
        total += cost_per_unit * qty
    return total, complete


def build_tenant_product_mix_snapshot(db: Session, event: BazarEventTable) -> TenantFeeProductMixSnapshot:
    products = {row.id: row for row in db.scalars(select(ProductTable)).all()}
    recipes = {row.product_id: row for row in db.scalars(select(RecipeTable)).all()}
    ingredients = {row.id: row for row in db.scalars(select(IngredientTable)).all()}
    rows: List[TenantFeeProductMixSnapshotRow] = []
    missing: List[str] = []

    for item in event.product_mix or []:
        product_id = str(item.get("productId") or "")
        qty = dec(item.get("qty"))
        if qty <= 0:
            continue
        product = products.get(product_id)
        if not product:
            continue
        pricing = (product.prices or {}).get(event.outlet) or {}
        if not pricing.get("available"):
            continue
        price = dec(pricing.get("hargaJual"))
        hpp, complete = product_unit_hpp(product_id, recipes, ingredients, products)
        if not complete:
            missing.append(product.nama)
        rows.append(TenantFeeProductMixSnapshotRow(
            productId=product.id,
            nama=product.nama,
            qty=decimal_result(qty),
            hargaJual=decimal_result(price),
            hppPerUnit=decimal_result(hpp),
            totalRevenue=decimal_result(price * qty),
            totalHpp=decimal_result(hpp * qty),
        ))

    total_qty = sum(dec(row.qty) for row in rows)
    total_revenue = sum(dec(row.totalRevenue) for row in rows)
    total_hpp = sum(dec(row.totalHpp) for row in rows)
    return TenantFeeProductMixSnapshot(
        source="PRODUCT_MIX",
        rows=rows,
        totalQty=decimal_result(total_qty),
        totalRevenue=decimal_result(total_revenue),
        totalHpp=decimal_result(total_hpp),
        missingRecipeProducts=sorted(set(missing)),
    )


def resolve_aov_hpp(payload: TenantFeeCalculationInput, snapshot: TenantFeeProductMixSnapshot) -> tuple[Decimal, Decimal, str]:
    total_qty = dec(snapshot.totalQty)
    total_revenue = dec(snapshot.totalRevenue)
    total_hpp = dec(snapshot.totalHpp)
    if payload.aovHppSource == "PRODUCT_MIX" and total_qty > 0 and total_revenue > 0:
        return total_revenue / total_qty, total_hpp / total_revenue, "PRODUCT_MIX"
    if payload.averageOrderValue is None or payload.hppRate is None:
        raise HTTPException(status_code=400, detail="Product mix belum valid. Isi AOV, HPP, dan alasan manual override.")
    if not payload.manualOverrideReason:
        raise HTTPException(status_code=400, detail="Alasan manual override wajib diisi.")
    return dec(payload.averageOrderValue), dec(payload.hppRate), "MANUAL"


def calculate_tenant_fee(payload: TenantFeeCalculationInput, snapshot: TenantFeeProductMixSnapshot, duration_days: Decimal) -> tuple[Decimal, Decimal, TenantFeeDerivedResult, str]:
    if payload.premiumAdjustmentRate > 0 and not payload.premiumFacilitiesNotes:
        raise HTTPException(status_code=400, detail="Catatan fasilitas premium wajib diisi jika premium adjustment > 0.")
    aov, hpp_rate, source = resolve_aov_hpp(payload, snapshot)
    if aov <= 0:
        raise HTTPException(status_code=400, detail="AOV wajib lebih besar dari 0.")
    if hpp_rate < 0 or hpp_rate > 1:
        raise HTTPException(status_code=400, detail="HPP harus berada di antara 0 dan 100%.")

    invited = dec(payload.invitedGuests)
    attendance_rate = dec(payload.attendanceRate)
    purchase_rate = dec(payload.purchaseRate)
    tx_per_buyer = dec(payload.transactionsPerBuyer)
    tenant_count = dec(payload.tenantCount)
    visitor_budget = dec(payload.visitorSpendingBudget) if payload.visitorSpendingBudget is not None else None
    operational_cost = dec(payload.operationalCost)
    target_profit = dec(payload.targetProfit)
    premium_rate = dec(payload.premiumAdjustmentRate)
    offered_rent = dec(payload.offeredRent) if payload.offeredRent is not None else None

    potential_attendance = invited * attendance_rate
    buyers = potential_attendance * purchase_rate
    buyers_per_tenant = buyers / tenant_count
    total_transactions = buyers * tx_per_buyer
    transactions_per_tenant = total_transactions / tenant_count
    estimated_spend_per_buyer = tx_per_buyer * aov
    budget_utilization_rate: Optional[Decimal] = None
    total_potential_visitor_budget: Optional[Decimal] = None
    budget_variance: Optional[Decimal] = None
    budget_status: TenantFeeBudgetValidationStatus = "BELUM_DINILAI"
    total_projected_event_revenue = total_transactions * aov
    if visitor_budget is not None and visitor_budget > 0:
        budget_utilization_rate = (estimated_spend_per_buyer / visitor_budget) * Decimal("100")
        total_potential_visitor_budget = buyers * visitor_budget
        budget_variance = total_potential_visitor_budget - total_projected_event_revenue
        if budget_utilization_rate <= Decimal("80"):
            budget_status = "KONSERVATIF"
        elif budget_utilization_rate <= Decimal("100"):
            budget_status = "REALISTIS"
        else:
            budget_status = "MELEBIHI_BUDGET"
    revenue_per_tenant = transactions_per_tenant * aov
    hpp_amount = revenue_per_tenant * hpp_rate
    gross_profit = revenue_per_tenant - hpp_amount
    break_even_rent = gross_profit - operational_cost
    fair_rent_analytical = break_even_rent - target_profit
    fair_rent_display = max(Decimal("0"), fair_rent_analytical)
    premium_max = fair_rent_display * (Decimal("1") + premium_rate)

    offer_status: TenantFeeOfferStatus = "NO_OFFER"
    offered_profit: Optional[Decimal] = None
    if offered_rent is not None:
        offered_profit = gross_profit - operational_cost - offered_rent
        if fair_rent_analytical >= 0 and offered_rent <= fair_rent_analytical:
            offer_status = "LAYAK"
        elif offered_rent <= break_even_rent:
            offer_status = "PERTIMBANGKAN"
        else:
            offer_status = "TIDAK_LAYAK"
    elif fair_rent_analytical < 0:
        offer_status = "TIDAK_LAYAK"

    day_divisor = duration_days if duration_days > 0 else Decimal("1")
    result = TenantFeeDerivedResult(
        potentialAttendance=decimal_result(potential_attendance),
        buyers=decimal_result(buyers),
        buyersPerTenant=decimal_result(buyers_per_tenant),
        totalTransactions=decimal_result(total_transactions),
        transactionsPerTenant=decimal_result(transactions_per_tenant),
        estimatedSpendPerBuyer=decimal_result(estimated_spend_per_buyer),
        budgetUtilizationRate=decimal_result(budget_utilization_rate) if budget_utilization_rate is not None else None,
        totalPotentialVisitorBudget=decimal_result(total_potential_visitor_budget) if total_potential_visitor_budget is not None else None,
        totalProjectedEventRevenue=decimal_result(total_projected_event_revenue),
        budgetVariance=decimal_result(budget_variance) if budget_variance is not None else None,
        budgetValidationStatus=budget_status,
        revenuePerTenant=decimal_result(revenue_per_tenant),
        hppAmount=decimal_result(hpp_amount),
        grossProfit=decimal_result(gross_profit),
        breakEvenRent=decimal_result(break_even_rent),
        fairRentAnalytical=decimal_result(fair_rent_analytical),
        fairRentDisplay=decimal_result(fair_rent_display),
        conservativeRentLow=decimal_result(fair_rent_display * Decimal("0.85")),
        conservativeRentHigh=decimal_result(fair_rent_display * Decimal("0.90")),
        fairRentLow=decimal_result(fair_rent_display * Decimal("0.90")),
        fairRentHigh=decimal_result(fair_rent_display),
        premiumMaxRent=decimal_result(premium_max),
        offeredRentProfit=decimal_result(offered_profit) if offered_profit is not None else None,
        offerStatus=offer_status,
        averageTransactionsPerDay=decimal_result(total_transactions / day_divisor),
        averageRevenuePerDay=decimal_result(revenue_per_tenant / day_divisor),
        rounded={
            "fairRentDisplay": money(round_to(fair_rent_display, Decimal("10000"))),
            "commercialFairRent": money(round_to(fair_rent_display, Decimal("50000"))),
            "premiumMaxRent": money(round_to(premium_max, Decimal("50000"))),
        },
    )
    return aov, hpp_rate, result, source


def build_tenant_fee_row(db: Session, event: BazarEventTable, payload: TenantFeeCalculationInput, existing: Optional[TenantFeeCalculationTable] = None) -> TenantFeeCalculationTable:
    snapshot = build_tenant_product_mix_snapshot(db, event)
    duration_days = max(Decimal("1"), dec(event.durasi_hari, "1"))
    aov, hpp_rate, result, source = calculate_tenant_fee(payload, snapshot, duration_days)
    now = datetime.now(timezone.utc)
    row = existing or TenantFeeCalculationTable(id=payload.id or f"tfee-{uuid4()}", created_at=now)
    row.bazar_event_id = event.id
    row.event_name_snapshot = event.nama
    row.event_date_snapshot = event.tanggal
    row.duration_days = duration_days
    row.invited_guests = dec(payload.invitedGuests)
    row.attendance_rate = dec(payload.attendanceRate)
    row.purchase_rate = dec(payload.purchaseRate)
    row.transactions_per_buyer = dec(payload.transactionsPerBuyer)
    row.tenant_count = dec(payload.tenantCount)
    row.visitor_spending_budget = dec(payload.visitorSpendingBudget) if payload.visitorSpendingBudget is not None else None
    row.average_order_value = aov
    row.hpp_rate = hpp_rate
    row.aov_hpp_source = source
    row.manual_override_reason = payload.manualOverrideReason if source == "MANUAL" else None
    row.operational_cost = dec(payload.operationalCost)
    row.target_profit = dec(payload.targetProfit)
    row.offered_rent = dec(payload.offeredRent) if payload.offeredRent is not None else None
    row.free_consumption_type = payload.freeConsumptionType
    row.premium_adjustment_rate = dec(payload.premiumAdjustmentRate)
    row.premium_facilities_notes = payload.premiumFacilitiesNotes
    row.product_mix_snapshot = snapshot.model_dump()
    row.derived_result = result.model_dump()
    row.formula_version = TENANT_FEE_FORMULA_VERSION
    row.scenario_type = payload.scenarioType
    row.notes = payload.notes
    row.created_by = row.created_by or "local-user"
    row.updated_at = now
    return row


@contextmanager
def db_session():
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def replace_row(db: Session, row: Any) -> None:
    db.merge(row)


def seed_database(db: Session, reset: bool = False) -> None:
    if not reset:
        return
    for table in [TenantFeeAiAnalysisTable, TenantFeeCalculationTable, GlobalOperationalCostTable, SettingTable, BazarEventTable, RecipeTable, OverheadTable, ProductTable, IngredientTable]:
        db.query(table).delete()


def ensure_schema() -> None:
    Base.metadata.create_all(bind=engine)
    with engine.begin() as conn:
        conn.execute(text("ALTER TABLE overheads ADD COLUMN IF NOT EXISTS data JSONB"))
        conn.execute(text("ALTER TABLE tenant_fee_calculations ADD COLUMN IF NOT EXISTS visitor_spending_budget NUMERIC(18, 4)"))


app = FastAPI(title="FORU HPP API")
api_router = APIRouter(prefix="/api")


@app.on_event("startup")
def startup() -> None:
    ensure_schema()


@api_router.get("/")
def root() -> Dict[str, str]:
    return {"message": "FORU HPP API"}


@api_router.post("/seed/ensure")
def ensure_seed() -> Dict[str, bool]:
    with db_session() as db:
        seed_database(db, reset=False)
    return {"ok": True}


@api_router.post("/seed/reset")
def reset_seed() -> Dict[str, bool]:
    with db_session() as db:
        seed_database(db, reset=True)
    return {"ok": True}


@api_router.get("/active-outlet")
def get_active_outlet() -> Dict[str, str]:
    with db_session() as db:
        setting = db.get(SettingTable, "active_outlet")
        if setting and isinstance(setting.value, dict) and setting.value.get("outlet"):
            return {"outlet": setting.value["outlet"]}
        first = db.scalars(select(OverheadTable).order_by(OverheadTable.outlet)).first()
        return {"outlet": first.outlet if first else ""}


@api_router.put("/active-outlet")
def set_active_outlet(payload: Dict[str, str]) -> Dict[str, str]:
    outlet = (payload.get("outlet") or "").strip()
    with db_session() as db:
        db.merge(SettingTable(key="active_outlet", value={"outlet": outlet}))
    return {"outlet": outlet}


@api_router.get("/outlets", response_model=List[str])
def list_outlets() -> List[str]:
    with db_session() as db:
        return [row.outlet for row in db.scalars(select(OverheadTable).order_by(OverheadTable.outlet)).all()]


@api_router.get("/ingredients", response_model=List[Ingredient])
def list_ingredients() -> List[Ingredient]:
    with db_session() as db:
        return [row_to_ingredient(row) for row in db.scalars(select(IngredientTable).order_by(IngredientTable.nama)).all()]


@api_router.put("/ingredients/{item_id}", response_model=Ingredient)
def save_ingredient(item_id: str, item: Ingredient) -> Ingredient:
    if item_id != item.id:
        raise HTTPException(status_code=400, detail="Ingredient id mismatch")
    with db_session() as db:
        replace_row(db, ingredient_to_row(item))
    return item


@api_router.delete("/ingredients/{item_id}")
def delete_ingredient(item_id: str) -> Dict[str, bool]:
    with db_session() as db:
        row = db.get(IngredientTable, item_id)
        if row:
            db.delete(row)
        for recipe in db.scalars(select(RecipeTable)).all():
            recipe.items = [i for i in (recipe.items or []) if i.get("ingredientId") != item_id]
    return {"ok": True}


@api_router.get("/products", response_model=List[Product])
def list_products() -> List[Product]:
    with db_session() as db:
        return [row_to_product(row) for row in db.scalars(select(ProductTable).order_by(ProductTable.nama)).all()]


@api_router.put("/products/{item_id}", response_model=Product)
def save_product(item_id: str, item: Product) -> Product:
    if item_id != item.id:
        raise HTTPException(status_code=400, detail="Product id mismatch")
    with db_session() as db:
        replace_row(db, product_to_row(item))
    return item


@api_router.delete("/products/{item_id}")
def delete_product(item_id: str) -> Dict[str, bool]:
    with db_session() as db:
        product = db.get(ProductTable, item_id)
        recipe = db.get(RecipeTable, item_id)
        if product:
            db.delete(product)
        if recipe:
            db.delete(recipe)
        for existing_recipe in db.scalars(select(RecipeTable)).all():
            existing_recipe.items = [
                item
                for item in (existing_recipe.items or [])
                if not (item.get("type") == "product" and item.get("ingredientId") == item_id)
            ]
    return {"ok": True}


@api_router.get("/recipes", response_model=List[Recipe])
def list_recipes() -> List[Recipe]:
    with db_session() as db:
        return [row_to_recipe(row) for row in db.scalars(select(RecipeTable).order_by(RecipeTable.product_id)).all()]


@api_router.get("/recipes/{product_id}", response_model=Optional[Recipe])
def get_recipe(product_id: str) -> Optional[Recipe]:
    with db_session() as db:
        row = db.get(RecipeTable, product_id)
        return row_to_recipe(row) if row else None


@api_router.put("/recipes/{product_id}", response_model=Recipe)
def save_recipe(product_id: str, item: Recipe) -> Recipe:
    if product_id != item.productId:
        raise HTTPException(status_code=400, detail="Recipe product id mismatch")
    with db_session() as db:
        replace_row(db, recipe_to_row(item))
    return item


@api_router.get("/overheads", response_model=List[Overhead])
def list_overheads() -> List[Overhead]:
    with db_session() as db:
        return [row_to_overhead(row) for row in db.scalars(select(OverheadTable).order_by(OverheadTable.outlet)).all()]


@api_router.get("/overheads/{outlet}", response_model=Optional[Overhead])
def get_overhead(outlet: str) -> Optional[Overhead]:
    with db_session() as db:
        row = db.get(OverheadTable, outlet)
        return row_to_overhead(row) if row else None


@api_router.put("/overheads/{outlet}", response_model=Overhead)
def save_overhead(outlet: str, item: Overhead) -> Overhead:
    if outlet != item.outlet:
        raise HTTPException(status_code=400, detail="Overhead outlet mismatch")
    with db_session() as db:
        replace_row(db, overhead_to_row(item))
    return item


@api_router.get("/global-operational-costs")
def list_global_operational_costs() -> List[Dict[str, Any]]:
    with db_session() as db:
        rows = db.scalars(select(GlobalOperationalCostTable).order_by(GlobalOperationalCostTable.name)).all()
        return [row.data for row in rows]


@api_router.put("/global-operational-costs/{cost_id}")
def save_global_operational_cost(cost_id: str, item: Dict[str, Any]) -> Dict[str, Any]:
    if cost_id != item.get("id"):
        raise HTTPException(status_code=400, detail="Global operational cost id mismatch")
    with db_session() as db:
        db.merge(GlobalOperationalCostTable(id=cost_id, name=str(item.get("name") or ""), data=item))
    return item


@api_router.delete("/global-operational-costs/{cost_id}")
def delete_global_operational_cost(cost_id: str) -> Dict[str, bool]:
    with db_session() as db:
        row = db.get(GlobalOperationalCostTable, cost_id)
        if row:
            db.delete(row)
    return {"ok": True}


@api_router.get("/bazar-events", response_model=List[BazarEvent])
def list_events() -> List[BazarEvent]:
    with db_session() as db:
        return [row_to_event(row) for row in db.scalars(select(BazarEventTable).order_by(BazarEventTable.tanggal)).all()]


@api_router.get("/bazar-events/{event_id}", response_model=Optional[BazarEvent])
def get_event(event_id: str) -> Optional[BazarEvent]:
    with db_session() as db:
        row = db.get(BazarEventTable, event_id)
        return row_to_event(row) if row else None


@api_router.put("/bazar-events/{event_id}", response_model=BazarEvent)
def save_event(event_id: str, item: BazarEvent) -> BazarEvent:
    if event_id != item.id:
        raise HTTPException(status_code=400, detail="Event id mismatch")
    with db_session() as db:
        replace_row(db, event_to_row(item))
    return item


@api_router.delete("/bazar-events/{event_id}")
def delete_event(event_id: str) -> Dict[str, bool]:
    with db_session() as db:
        row = db.get(BazarEventTable, event_id)
        if row:
            db.delete(row)
    return {"ok": True}


def get_event_or_404(db: Session, event_id: str) -> BazarEventTable:
    event = db.get(BazarEventTable, event_id)
    if not event:
        raise HTTPException(status_code=404, detail="Event tidak ditemukan")
    return event


def get_tenant_fee_or_404(db: Session, event_id: str, calculation_id: str) -> TenantFeeCalculationTable:
    row = db.get(TenantFeeCalculationTable, calculation_id)
    if not row or row.bazar_event_id != event_id:
        raise HTTPException(status_code=404, detail="Kalkulasi tenant fee tidak ditemukan")
    return row


@api_router.post("/bazar-events/{event_id}/tenant-fee-calculations/preview", response_model=TenantFeeCalculation)
def preview_tenant_fee(event_id: str, item: TenantFeeCalculationInput) -> TenantFeeCalculation:
    with db_session() as db:
        event = get_event_or_404(db, event_id)
        row = build_tenant_fee_row(db, event, item)
        return row_to_tenant_fee(row)


@api_router.get("/bazar-events/{event_id}/tenant-fee-calculations", response_model=List[TenantFeeCalculation])
def list_tenant_fees(event_id: str) -> List[TenantFeeCalculation]:
    with db_session() as db:
        get_event_or_404(db, event_id)
        rows = db.scalars(
            select(TenantFeeCalculationTable)
            .where(TenantFeeCalculationTable.bazar_event_id == event_id)
            .order_by(TenantFeeCalculationTable.updated_at.desc())
        ).all()
        return [row_to_tenant_fee(row) for row in rows]


@api_router.get("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}", response_model=TenantFeeCalculation)
def get_tenant_fee(event_id: str, calculation_id: str) -> TenantFeeCalculation:
    with db_session() as db:
        return row_to_tenant_fee(get_tenant_fee_or_404(db, event_id, calculation_id))


@api_router.post("/bazar-events/{event_id}/tenant-fee-calculations", response_model=TenantFeeCalculation)
def create_tenant_fee(event_id: str, item: TenantFeeCalculationInput) -> TenantFeeCalculation:
    with db_session() as db:
        event = get_event_or_404(db, event_id)
        row = build_tenant_fee_row(db, event, item)
        db.add(row)
        db.flush()
        return row_to_tenant_fee(row)


@api_router.put("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}", response_model=TenantFeeCalculation)
def update_tenant_fee(event_id: str, calculation_id: str, item: TenantFeeCalculationInput) -> TenantFeeCalculation:
    with db_session() as db:
        event = get_event_or_404(db, event_id)
        existing = get_tenant_fee_or_404(db, event_id, calculation_id)
        row = build_tenant_fee_row(db, event, item, existing=existing)
        db.merge(row)
        db.flush()
        return row_to_tenant_fee(row)


@api_router.delete("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}")
def delete_tenant_fee(event_id: str, calculation_id: str) -> Dict[str, bool]:
    with db_session() as db:
        row = get_tenant_fee_or_404(db, event_id, calculation_id)
        db.delete(row)
    return {"ok": True}


@api_router.post("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}/duplicate", response_model=TenantFeeCalculation)
def duplicate_tenant_fee(event_id: str, calculation_id: str) -> TenantFeeCalculation:
    with db_session() as db:
        source = get_tenant_fee_or_404(db, event_id, calculation_id)
        event = get_event_or_404(db, event_id)
        payload = TenantFeeCalculationInput(
            invitedGuests=money(dec(source.invited_guests)),
            attendanceRate=money(dec(source.attendance_rate)),
            purchaseRate=money(dec(source.purchase_rate)),
            transactionsPerBuyer=money(dec(source.transactions_per_buyer)),
            tenantCount=money(dec(source.tenant_count)),
            visitorSpendingBudget=money(dec(source.visitor_spending_budget)) if source.visitor_spending_budget is not None else None,
            averageOrderValue=money(dec(source.average_order_value)),
            hppRate=money(dec(source.hpp_rate)),
            aovHppSource=source.aov_hpp_source,
            manualOverrideReason=source.manual_override_reason,
            operationalCost=money(dec(source.operational_cost)),
            targetProfit=money(dec(source.target_profit)),
            offeredRent=money(dec(source.offered_rent)) if source.offered_rent is not None else None,
            freeConsumptionType=source.free_consumption_type,
            premiumAdjustmentRate=money(dec(source.premium_adjustment_rate)),
            premiumFacilitiesNotes=source.premium_facilities_notes,
            scenarioType=source.scenario_type,
            notes=f"Copy dari {source.id}",
        )
        row = build_tenant_fee_row(db, event, payload)
        db.add(row)
        db.flush()
        return row_to_tenant_fee(row)


def ai_enabled() -> bool:
    return os.environ.get("OPENAI_AI_ANALYSIS_ENABLED", "false").lower() in {"1", "true", "yes", "on"}


def tenant_fee_fingerprint(calculation: TenantFeeCalculation) -> str:
    result = calculation.derivedResult
    payload = {
        "calculationId": calculation.id,
        "formulaVersion": calculation.formulaVersion,
        "offeredRent": calculation.offeredRent,
        "invitedGuests": calculation.invitedGuests,
        "attendanceRate": calculation.attendanceRate,
        "purchaseRate": calculation.purchaseRate,
        "transactionsPerBuyer": calculation.transactionsPerBuyer,
        "tenantCount": calculation.tenantCount,
        "visitorSpendingBudget": calculation.visitorSpendingBudget,
        "averageOrderValue": calculation.averageOrderValue,
        "hppRate": calculation.hppRate,
        "operationalCost": calculation.operationalCost,
        "targetProfit": calculation.targetProfit,
        "premiumAdjustmentRate": calculation.premiumAdjustmentRate,
        "estimatedSpendPerBuyer": result.estimatedSpendPerBuyer,
        "budgetUtilizationRate": result.budgetUtilizationRate,
        "totalPotentialVisitorBudget": result.totalPotentialVisitorBudget,
        "totalProjectedEventRevenue": result.totalProjectedEventRevenue,
        "budgetValidationStatus": result.budgetValidationStatus,
        "fairRentDisplay": result.fairRentDisplay,
        "breakEvenRent": result.breakEvenRent,
        "offerStatus": result.offerStatus,
    }
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def build_ai_input_snapshot(calculation: TenantFeeCalculation) -> Dict[str, Any]:
    return {
        "calculationId": calculation.id,
        "calculatedAt": calculation.updatedAt,
        "calculationFingerprint": tenant_fee_fingerprint(calculation),
        "event": {
            "name": calculation.eventNameSnapshot,
            "date": calculation.eventDateSnapshot,
            "durationDays": calculation.durationDays,
        },
        "inputs": {
            "calculationId": calculation.id,
            "formulaVersion": calculation.formulaVersion,
            "calculatedAt": calculation.updatedAt,
            "invitedGuests": calculation.invitedGuests,
            "attendanceRate": calculation.attendanceRate,
            "purchaseRate": calculation.purchaseRate,
            "transactionsPerBuyer": calculation.transactionsPerBuyer,
            "tenantCount": calculation.tenantCount,
            "visitorSpendingBudget": calculation.visitorSpendingBudget,
            "averageOrderValue": calculation.averageOrderValue,
            "hppRate": calculation.hppRate,
            "operationalCost": calculation.operationalCost,
            "targetProfit": calculation.targetProfit,
            "offeredRent": calculation.offeredRent,
            "freeConsumptionType": calculation.freeConsumptionType,
            "premiumAdjustmentRate": calculation.premiumAdjustmentRate,
        },
        "derivedResult": calculation.derivedResult.model_dump(),
        "productMixSummary": {
            "source": calculation.productMixSnapshot.source,
            "totalQty": calculation.productMixSnapshot.totalQty,
            "totalRevenue": calculation.productMixSnapshot.totalRevenue,
            "totalHpp": calculation.productMixSnapshot.totalHpp,
            "products": [
                {"nama": row.nama, "qty": row.qty, "hargaJual": row.hargaJual, "hppPerUnit": row.hppPerUnit}
                for row in calculation.productMixSnapshot.rows[:12]
            ],
        },
        "formulaVersion": calculation.formulaVersion,
    }


@api_router.post("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}/ai-analysis", response_model=TenantFeeAiAnalysis)
def generate_tenant_fee_ai_analysis(event_id: str, calculation_id: str) -> TenantFeeAiAnalysis:
    with db_session() as db:
        calculation_row = get_tenant_fee_or_404(db, event_id, calculation_id)
        calculation = row_to_tenant_fee(calculation_row)
        model = os.environ.get("OPENAI_MODEL", "gpt-4.1-mini")
        analysis = TenantFeeAiAnalysisTable(
            id=f"tfai-{uuid4()}",
            tenant_fee_calculation_id=calculation_id,
            input_snapshot=build_ai_input_snapshot(calculation),
            model=model,
            prompt_version=TENANT_FEE_AI_PROMPT_VERSION,
            status="PENDING",
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        db.add(analysis)
        db.flush()

        if not ai_enabled() or not os.environ.get("OPENAI_API_KEY"):
            analysis.status = "FAILED"
            analysis.error_code = "AI_DISABLED_OR_MISSING_KEY"
            analysis.updated_at = datetime.now(timezone.utc)
            return row_to_ai_analysis(analysis)

        try:
            from openai import OpenAI

            client = OpenAI(api_key=os.environ["OPENAI_API_KEY"], timeout=float(os.environ.get("OPENAI_TIMEOUT_MS", "20000")) / 1000)
            schema = TenantFeeAiOutput.model_json_schema()
            response = client.responses.create(
                model=model,
                input=[
                    {
                        "role": "system",
                        "content": (
                            "Anda analis finansial event tenant F&B. Jangan hitung ulang atau mengubah angka. "
                            "Gunakan hanya snapshot JSON, termasuk validasi Budget Jajan Pengunjung dari calculation engine. Berikan analisis singkat Bahasa Indonesia. "
                            "Jangan membuat teks WhatsApp."
                        ),
                    },
                    {"role": "user", "content": json.dumps(analysis.input_snapshot, ensure_ascii=False)},
                ],
                text={
                    "format": {
                        "type": "json_schema",
                        "name": "tenant_fee_ai_analysis",
                        "schema": schema,
                        "strict": True,
                    }
                },
            )
            output_text = response.output_text
            output = TenantFeeAiOutput.model_validate_json(output_text)
            analysis.output_json = output.model_dump()
            analysis.provider_response_id = response.id
            analysis.usage_json = response.usage.model_dump() if getattr(response, "usage", None) else None
            analysis.status = "SUCCEEDED"
        except Exception as exc:
            logging.warning("Tenant fee AI analysis failed: %s", exc)
            analysis.status = "FAILED"
            analysis.error_code = "OPENAI_REQUEST_FAILED"
        analysis.updated_at = datetime.now(timezone.utc)
        return row_to_ai_analysis(analysis)


@api_router.get("/bazar-events/{event_id}/tenant-fee-calculations/{calculation_id}/ai-analysis/latest", response_model=Optional[TenantFeeAiAnalysis])
def get_latest_tenant_fee_ai_analysis(event_id: str, calculation_id: str) -> Optional[TenantFeeAiAnalysis]:
    with db_session() as db:
        get_tenant_fee_or_404(db, event_id, calculation_id)
        row = db.scalars(
            select(TenantFeeAiAnalysisTable)
            .where(TenantFeeAiAnalysisTable.tenant_fee_calculation_id == calculation_id)
            .order_by(TenantFeeAiAnalysisTable.created_at.desc())
        ).first()
        return row_to_ai_analysis(row) if row else None


app.include_router(api_router)
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
