import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

vi.mock("@/lib/tms-tenant-auth", () => ({
  authorizeTmsScope: vi.fn(async () => ({
    ok: true,
    scope: { allowedClientIds: "all", isSuperAdmin: false, canAccessAllClients: true },
    selectedClientId: null,
  })),
  applyClientScope: (query: unknown) => query,
  isRecordInScope: () => true,
  fetchScopedVehicleMap: vi.fn(async () => "all"),
  isVehicleInScopedMap: () => true,
  normalizeTenantPlateKey: (value: string | null | undefined) => (value ?? "").toUpperCase(),
}));

vi.mock("@/lib/supabase-server", () => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: vi.fn(),
}));

vi.mock("@/lib/tms-epod-data", () => ({
  listAssignments: vi.fn(),
  countAssignmentsByLifecycle: vi.fn(),
  getStopDetail: vi.fn(),
  getAssignmentByTask: vi.fn(),
  getAssignmentExportData: vi.fn(),
  getSnapshotExportDataByTask: vi.fn(),
  getAssignmentDetail: vi.fn(),
}));

import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import {
  countAssignmentsByLifecycle,
  getAssignmentByTask,
  getAssignmentDetail,
  getAssignmentExportData,
  getSnapshotExportDataByTask,
  getStopDetail,
  listAssignments,
} from "@/lib/tms-epod-data";
import { GET as listEpod } from "@/app/api/tms/epod/route";
import { POST as createUpload } from "@/app/api/tms/epod/uploads/route";
import { POST as submitStop } from "@/app/api/tms/epod/stops/[stopId]/submissions/route";
import { GET as exportEpod } from "@/app/api/tms/epod/by-task/[taskId]/export/route";
import { POST as revertAssignment } from "@/app/api/tms/epod/[assignmentId]/revert/route";
import { PATCH as patchRoster } from "@/app/api/tms/epod/[assignmentId]/roster/route";
import { POST as forceRelease } from "@/app/api/tms/epod/[assignmentId]/force-release/route";

const createClientMock = vi.mocked(createClient);
const createAdminMock = vi.mocked(createAdminClient);
const listAssignmentsMock = vi.mocked(listAssignments);
const countMock = vi.mocked(countAssignmentsByLifecycle);
const getStopDetailMock = vi.mocked(getStopDetail);
const getAssignmentDetailMock = vi.mocked(getAssignmentDetail);
const getAssignmentByTaskMock = vi.mocked(getAssignmentByTask);
const getAssignmentExportDataMock = vi.mocked(getAssignmentExportData);
const getSnapshotExportDataByTaskMock = vi.mocked(getSnapshotExportDataByTask);

function mockProfile(permissions: string[], accountType = "internal") {
  createClientMock.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: { id: "user-1" } }, error: null }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              status: "Aktif",
              account_type: accountType,
              roles: { id: 1, nama: "Ops", level: 10, permissions, status: "Aktif" },
            },
            error: null,
          }),
        }),
      }),
    }),
  } as never);
}

function mockUnauthenticated() {
  createClientMock.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: null }, error: null }) },
  } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  countMock.mockResolvedValue({
    actionable: 2,
    tripEndedPending: 1,
    epodCompleted: 3,
    cancelled: 0,
    total: 6,
  });
});

describe("GET /api/tms/epod", () => {
  it("menolak pemanggil tanpa sesi dengan 401", async () => {
    mockUnauthenticated();
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod"));
    expect(response.status).toBe(401);
    expect(listAssignmentsMock).not.toHaveBeenCalled();
  });

  it("menolak akun eksternal tanpa permission TMS dengan 403", async () => {
    mockProfile(["dashboard"], "external");
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod"));
    expect(response.status).toBe(403);
    expect(listAssignmentsMock).not.toHaveBeenCalled();
  });

  it("menolak user tanpa permission e-POD dengan 403", async () => {
    mockProfile(["dashboard"]);
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod"));
    expect(response.status).toBe(403);
  });

  it("mengizinkan tms.view membaca daftar dengan no-store", async () => {
    mockProfile(["tms.view"]);
    listAssignmentsMock.mockResolvedValue({
      items: [
        {
          id: "a1",
          taskId: "t1",
          taskNumber: "FO-1",
          status: "OPEN",
          taskStatusRaw: "STARTED",
          vehicleId: 1,
          licensePlate: "B 1",
          vendorDriverName: null,
          assignedEmployeeId: null,
          assignedRole: null,
          assignedSource: null,
          assignedReason: null,
          assignedAt: null,
          assignedJabatanId: null,
          loadingStatus: "PENDING_LOADING",
          loadingCompletedAt: null,
          deliveryDoneCount: 0,
          deliveryTotalCount: 3,
          snapshotAt: "2026-09-22T00:00:00Z",
          operationalDate: "2026-09-22",
          completedAt: null,
          frozenAt: null,
          lastSyncedAt: null,
          clientId: null,
          clientCode: "TUKU",
          clientSlug: "tuku",
          clientName: "Tuku",
          assignedName: null,
          assignedRoleLabel: null,
        },
      ],
      total: 1,
    });

    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod?page=1&limit=15"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(listAssignmentsMock).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: 15, status: undefined, bucket: undefined }),
      "all",
    );
    const payload = (await response.json()) as { data: unknown[]; meta: { total: number; counts: { epodCompleted: number } } };
    expect(payload.data).toHaveLength(1);
    expect(payload.meta.total).toBe(1);
    expect(payload.meta.counts.epodCompleted).toBe(3);
  });

  it("meneruskan bucket lifecycle ke daftar", async () => {
    mockProfile(["tms.epod.view"]);
    listAssignmentsMock.mockResolvedValue({ items: [], total: 0 });
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod?bucket=TRIP_ENDED_PENDING"));
    expect(response.status).toBe(200);
    expect(listAssignmentsMock).toHaveBeenCalledWith(
      expect.objectContaining({ bucket: "TRIP_ENDED_PENDING" }),
      "all",
    );
  });

  it("mengabaikan bucket yang tidak dikenal", async () => {
    mockProfile(["tms.epod.view"]);
    listAssignmentsMock.mockResolvedValue({ items: [], total: 0 });
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod?bucket=ngawur"));
    expect(response.status).toBe(200);
    expect(listAssignmentsMock).toHaveBeenCalledWith(expect.objectContaining({ bucket: undefined }), "all");
  });

  it("meneruskan search ke daftar dan hitungan lifecycle", async () => {
    mockProfile(["tms.epod.view"]);
    listAssignmentsMock.mockResolvedValue({ items: [], total: 0 });
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod?search=FO-1"));
    expect(response.status).toBe(200);
    expect(listAssignmentsMock).toHaveBeenCalledWith(expect.objectContaining({ search: "FO-1" }), "all");
    expect(countMock).toHaveBeenCalledWith(
      expect.objectContaining({ search: "FO-1" }),
      "all",
    );
  });

  it("mengabaikan status filter yang tidak dikenal", async () => {
    mockProfile(["tms.epod.view"]);
    listAssignmentsMock.mockResolvedValue({ items: [], total: 0 });
    const response = await listEpod(new NextRequest("http://localhost/api/tms/epod?status=ngawur"));
    expect(response.status).toBe(200);
    expect(listAssignmentsMock).toHaveBeenCalledWith(expect.objectContaining({ status: undefined }), "all");
  });

  it("meneruskan rentang tanggal ke daftar dan hitungan status", async () => {
    mockProfile(["tms.epod.view"]);
    listAssignmentsMock.mockResolvedValue({ items: [], total: 0 });
    const response = await listEpod(
      new NextRequest(
        "http://localhost/api/tms/epod?dateFrom=2026-09-27T00:00:00%2B07:00&dateTo=2026-09-28T23:59:59.999%2B07:00",
      ),
    );
    expect(response.status).toBe(200);
    expect(listAssignmentsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        dateFrom: "2026-09-26T17:00:00.000Z",
        dateTo: "2026-09-28T16:59:59.999Z",
      }),
      "all",
    );
    expect(countMock).toHaveBeenCalledWith(
      {
        search: undefined,
        dateFrom: "2026-09-26T17:00:00.000Z",
        dateTo: "2026-09-28T16:59:59.999Z",
      },
      "all",
    );
  });
});

describe("POST /api/tms/epod/uploads", () => {
  function uploadRequest(body: unknown) {
    return new NextRequest("http://localhost/api/tms/epod/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("menolak user view-only dengan 403", async () => {
    mockProfile(["tms.epod.view"]);
    const response = await createUpload(
      uploadRequest({ stopId: "s1", mimeType: "image/jpeg", sizeBytes: 1000 }),
    );
    expect(response.status).toBe(403);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("menolak format file yang tidak diizinkan", async () => {
    mockProfile(["tms.epod.manage"]);
    const response = await createUpload(
      uploadRequest({ stopId: "s1", mimeType: "application/pdf", sizeBytes: 1000 }),
    );
    expect(response.status).toBe(400);
  });

  it("membuat signed upload url untuk pengelola", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue({
      stop: {
        id: "s1",
        assignmentId: "a1",
        sequence: 1,
        stopType: "LOADING",
        vendorPointId: null,
        vendorAddressId: null,
        pointName: null,
        address: null,
        latitude: null,
        longitude: null,
        arrivalActual: null,
        departureActual: null,
        visitStatusRaw: null,
      },
      assignment: { id: "a1", status: "OPEN" },
      submissions: [],
    } as never);

    const createSignedUploadUrl = vi.fn().mockResolvedValue({
      data: { path: "assignments/a1/stops/s1/foto.jpg", token: "tok" },
      error: null,
    });
    createAdminMock.mockReturnValue({
      storage: { from: () => ({ createSignedUploadUrl }) },
    } as never);

    const response = await createUpload(
      uploadRequest({ stopId: "s1", mimeType: "image/jpeg", sizeBytes: 1000, filename: "foto.jpg" }),
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { data: { bucket: string; path: string; token: string } };
    expect(payload.data.bucket).toBe("tms-epod-evidence");
    expect(payload.data.token).toBe("tok");
    expect(createSignedUploadUrl).toHaveBeenCalledWith(
      expect.stringMatching(/^assignments\/a1\/stops\/s1\/.+\.jpg$/),
      { upsert: false },
    );
  });

  it("menolak unggahan bukti baru pada titik kembali", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue({
      stop: { id: "s-return", assignmentId: "a1", stopType: "RETURN" },
      assignment: { id: "a1", status: "COMPLETED" },
      submissions: [],
    } as never);

    const response = await createUpload(
      uploadRequest({ stopId: "s-return", mimeType: "image/jpeg", sizeBytes: 1000 }),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toContain("Titik kembali");
    expect(createAdminMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/tms/epod/stops/[stopId]/submissions", () => {
  const deliveryStop = {
    stop: {
      id: "s1",
      assignmentId: "a1",
      sequence: 2,
      stopType: "DELIVERY",
      vendorPointId: null,
      vendorAddressId: null,
      pointName: "Toko A",
      address: null,
      latitude: -6.2,
      longitude: 106.8,
      arrivalActual: null,
      departureActual: null,
      visitStatusRaw: null,
    },
    assignment: { id: "a1", status: "IN_PROGRESS" },
    submissions: [],
  };

  function submitRequest(body: unknown) {
    return new NextRequest("http://localhost/api/tms/epod/stops/s1/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  const context = { params: Promise.resolve({ stopId: "s1" }) };

  it("menerima pengantaran tanpa barang", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue(deliveryStop as never);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "sub1" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);

    const response = await submitStop(
      submitRequest({
        result: "DELIVERED",
        recipientName: "Budi",
        latitude: -6.2,
        longitude: 106.8,
        evidence: [
          { path: "a/b.jpg", evidenceType: "PHOTO" },
          { path: "a/sign.png", evidenceType: "RECIPIENT_SIGNATURE" },
        ],
        items: [],
      }),
      context,
    );

    expect(response.status).toBe(200);
  });

  it("menolak pengantaran tanpa tanda tangan", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue(deliveryStop as never);

    const response = await submitStop(
      submitRequest({
        result: "DELIVERED",
        recipientName: "Budi",
        latitude: -6.2,
        longitude: 106.8,
        evidence: [{ path: "a/b.jpg", evidenceType: "PHOTO" }],
        items: [{ name: "Kopi", quantity: "1", unit: "" }],
      }),
      context,
    );

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toContain("Tanda tangan");
  });

  it("mengirim p_items kosong apa pun input barang", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue(deliveryStop as never);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "sub1" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);

    const response = await submitStop(
      submitRequest({
        result: "DELIVERED",
        recipientName: "Budi",
        latitude: -6.2,
        longitude: 106.8,
        evidence: [
          { path: "a/b.jpg", evidenceType: "PHOTO" },
          { path: "a/sign.png", evidenceType: "RECIPIENT_SIGNATURE" },
        ],
        items: [
          { name: "Kopi", quantity: "2", unit: "karton" },
          { name: "Gula", quantity: "1.5", unit: "" },
        ],
      }),
      context,
    );

    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "tms_epod_submit",
      expect.objectContaining({
        p_items: [],
        p_evidence: expect.arrayContaining([
          expect.objectContaining({ path: "a/b.jpg", evidence_type: "PHOTO" }),
          expect.objectContaining({ path: "a/sign.png", evidence_type: "RECIPIENT_SIGNATURE" }),
        ]),
      }),
    );
  });

  it("menolak pengiriman bukti baru pada titik kembali", async () => {
    mockProfile(["tms.epod.manage"]);
    getStopDetailMock.mockResolvedValue({
      ...deliveryStop,
      stop: { ...deliveryStop.stop, stopType: "RETURN" },
    } as never);

    const response = await submitStop(
      submitRequest({
        result: "DELIVERED",
        recipientName: "Budi",
        latitude: -6.2,
        longitude: 106.8,
        evidence: [{ path: "a/b.jpg", evidenceType: "PHOTO" }],
      }),
      context,
    );

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toContain("Titik kembali");
    expect(createAdminMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/tms/epod/[assignmentId]/revert", () => {
  const context = { params: Promise.resolve({ assignmentId: "a1" }) };

  function revertRequest() {
    return new NextRequest("http://localhost/api/tms/epod/a1/revert", { method: "POST" });
  }

  it("menolak user view-only dengan 403", async () => {
    mockProfile(["tms.epod.view"]);
    const response = await revertAssignment(revertRequest(), context);
    expect(response.status).toBe(403);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("mengembalikan 404 bila assignment tidak ditemukan", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Assignment e-POD tidak ditemukan." },
    });
    createAdminMock.mockReturnValue({ rpc } as never);

    const response = await revertAssignment(revertRequest(), context);
    expect(response.status).toBe(404);
    const payload = (await response.json()) as { error: string };
    expect(payload.error).toContain("tidak ditemukan");
  });

  it("memulihkan assignment dan mengembalikan detail", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "a1", status: "CLAIMED" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);
    getAssignmentDetailMock.mockResolvedValue({
      assignment: { id: "a1", status: "CLAIMED" },
    } as never);

    const response = await revertAssignment(revertRequest(), context);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("tms_epod_revert_cancellation", {
      p_assignment_id: "a1",
      p_actor_user: "user-1",
    });
    const payload = (await response.json()) as {
      data: { assignment: { status: string } };
    };
    expect(payload.data.assignment.status).toBe("CLAIMED");
  });
});

describe("PATCH /api/tms/epod/[assignmentId]/roster", () => {
  const context = { params: Promise.resolve({ assignmentId: "a1" }) };

  function rosterRequest(body: unknown) {
    return new NextRequest("http://localhost/api/tms/epod/a1/roster", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("menolak user view-only dengan 403", async () => {
    mockProfile(["tms.epod.view"]);
    const response = await patchRoster(rosterRequest({ employeeId: "e1" }), context);
    expect(response.status).toBe(403);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("menetapkan petugas lewat RPC set_petugas", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "a1", status: "CLAIMED" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);
    getAssignmentDetailMock.mockResolvedValue({ assignment: { id: "a1", status: "CLAIMED" } } as never);

    const response = await patchRoster(rosterRequest({ employeeId: "e1" }), context);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("tms_epod_set_petugas", {
      p_assignment_id: "a1",
      p_employee_id: "e1",
      p_reason: null,
      p_actor_user: "user-1",
    });
    const payload = (await response.json()) as { data: { assignment: { status: string } } };
    expect(payload.data.assignment.status).toBe("CLAIMED");
  });

  it("meneruskan alasan penugasan ke RPC set_petugas", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "a1", status: "CLAIMED" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);
    getAssignmentDetailMock.mockResolvedValue({ assignment: { id: "a1", status: "CLAIMED" } } as never);

    const response = await patchRoster(
      rosterRequest({ employeeId: "e1", reason: "Koordinator turun lapangan" }),
      context,
    );
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("tms_epod_set_petugas", {
      p_assignment_id: "a1",
      p_employee_id: "e1",
      p_reason: "Koordinator turun lapangan",
      p_actor_user: "user-1",
    });
  });

  it("mengosongkan petugas saat employeeId null", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({ data: { id: "a1", status: "OPEN" }, error: null });
    createAdminMock.mockReturnValue({ rpc } as never);
    getAssignmentDetailMock.mockResolvedValue({ assignment: { id: "a1", status: "OPEN" } } as never);

    const response = await patchRoster(rosterRequest({ employeeId: null }), context);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "tms_epod_set_petugas",
      expect.objectContaining({ p_employee_id: null }),
    );
  });

  it("mengembalikan 404 bila assignment tidak ditemukan", async () => {
    mockProfile(["tms.epod.manage"]);
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "Assignment e-POD tidak ditemukan." },
    });
    createAdminMock.mockReturnValue({ rpc } as never);

    const response = await patchRoster(rosterRequest({ employeeId: "e1" }), context);
    expect(response.status).toBe(404);
  });
});

describe("POST /api/tms/epod/[assignmentId]/force-release", () => {
  const context = { params: Promise.resolve({ assignmentId: "a1" }) };

  function releaseRequest(body: unknown) {
    return new NextRequest("http://localhost/api/tms/epod/a1/force-release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  function mockAdminWithData({
    stops = [] as { id: string }[],
    submissions = [] as { id: string }[],
    evidence = [] as { bucket_id: string; object_path: string }[],
    rpcError = null as { message: string } | null,
    removeError = null as { message: string } | null,
  } = {}) {
    const remove = vi.fn().mockResolvedValue({ error: removeError });
    const rpc = vi.fn().mockResolvedValue({
      data: { id: "a1", status: "OPEN" },
      error: rpcError,
    });
    const select = vi.fn().mockImplementation((columns: string) => {
      if (columns === "id") {
        return {
          eq: async () => ({ data: stops, error: null }),
          in: async () => ({ data: submissions, error: null }),
        };
      }
      return {
        in: async () => ({ data: evidence, error: null }),
      };
    });
    createAdminMock.mockReturnValue({
      from: () => ({ select }),
      rpc,
      storage: { from: () => ({ remove }) },
    } as never);
    return { remove, rpc };
  }

  it("menolak user view-only dengan 403", async () => {
    mockProfile(["tms.epod.view"]);
    const response = await forceRelease(
      releaseRequest({ reason: "reset" }),
      context,
    );
    expect(response.status).toBe(403);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("menolak tanpa alasan dengan 400", async () => {
    mockProfile(["tms.epod.manage"]);
    const response = await forceRelease(releaseRequest({ reason: "  " }), context);
    expect(response.status).toBe(400);
    expect(createAdminMock).not.toHaveBeenCalled();
  });

  it("memanggil force_release lalu menghapus file Storage", async () => {
    mockProfile(["tms.epod.manage"]);
    const { remove, rpc } = mockAdminWithData({
      stops: [{ id: "s1" }],
      submissions: [{ id: "sub1" }],
      evidence: [{ bucket_id: "tms-epod-evidence", object_path: "a/foto.jpg" }],
    });
    getAssignmentDetailMock.mockResolvedValue({ assignment: { id: "a1", status: "OPEN" } } as never);

    const response = await forceRelease(
      releaseRequest({ reason: "Salah petugas" }),
      context,
    );
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("tms_epod_force_release", {
      p_assignment_id: "a1",
      p_reason: "Salah petugas",
      p_actor_user: "user-1",
    });
    expect(remove).toHaveBeenCalledWith(["a/foto.jpg"]);
  });

  it("mengembalikan 404 bila assignment tidak ditemukan", async () => {
    mockProfile(["tms.epod.manage"]);
    mockAdminWithData({ rpcError: { message: "Assignment e-POD tidak ditemukan." } });

    const response = await forceRelease(releaseRequest({ reason: "reset" }), context);
    expect(response.status).toBe(404);
  });

  it("memberi warning bila penghapusan Storage gagal", async () => {
    mockProfile(["tms.epod.manage"]);
    mockAdminWithData({
      stops: [{ id: "s1" }],
      submissions: [{ id: "sub1" }],
      evidence: [{ bucket_id: "tms-epod-evidence", object_path: "a/foto.jpg" }],
      removeError: { message: "storage down" },
    });
    getAssignmentDetailMock.mockResolvedValue({ assignment: { id: "a1", status: "OPEN" } } as never);

    const response = await forceRelease(releaseRequest({ reason: "reset" }), context);
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { warning?: string };
    expect(payload.warning).toContain("storage down");
  });
});

describe("GET /api/tms/epod/by-task/[taskId]/export", () => {
  const context = { params: Promise.resolve({ taskId: "t1" }) };

  it("menolak akun tanpa akses e-POD", async () => {
    mockProfile(["dashboard"]);
    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(403);
    expect(getAssignmentByTaskMock).not.toHaveBeenCalled();
  });

  it("mengembalikan 404 bila FO tidak punya e-POD maupun snapshot", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue(null);
    getSnapshotExportDataByTaskMock.mockResolvedValue(null);
    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(404);
  });

  it("mengembalikan 409 bila FO belum selesai dan e-POD belum lengkap", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue({
      assignment: { id: "a1", status: "IN_PROGRESS", taskStatusRaw: "STARTED" },
      stops: [],
      currentByStop: {},
    } as never);
    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(409);
    expect(getAssignmentExportDataMock).not.toHaveBeenCalled();
  });

  it("mengizinkan export saat FO selesai meski e-POD belum lengkap", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue({
      assignment: { id: "a1", status: "IN_PROGRESS", taskStatusRaw: "ENDED" },
      stops: [],
      currentByStop: {},
    } as never);
    getAssignmentExportDataMock.mockResolvedValue({
      assignment: {
        id: "a1",
        status: "IN_PROGRESS",
        taskStatusRaw: "ENDED",
        deliveryDoneCount: 5,
        deliveryTotalCount: 6,
      },
      assignedName: "Andi",
      assignedRoleLabel: "Driver",
      stops: [],
      currentByStop: {},
      evidenceBySubmission: {},
      pointTemperatures: [],
    } as never);

    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(200);
    expect(getAssignmentExportDataMock).toHaveBeenCalledWith("a1", "all");
    const payload = (await response.json()) as {
      data: { assignment: { status: string; taskStatusRaw: string } };
    };
    expect(payload.data.assignment.status).toBe("IN_PROGRESS");
    expect(payload.data.assignment.taskStatusRaw).toBe("ENDED");
  });

  it("memakai snapshot Live Track saat FO selesai belum punya assignment e-POD", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue(null);
    getSnapshotExportDataByTaskMock.mockResolvedValue({
      assignment: {
        id: "snapshot:t1",
        taskId: "t1",
        taskNumber: "FO-1",
        status: "OPEN",
        taskStatusRaw: "ENDED",
        deliveryDoneCount: 0,
        deliveryTotalCount: 2,
      },
      assignedName: null,
      assignedRoleLabel: null,
      stops: [],
      currentByStop: {},
      evidenceBySubmission: {},
      pointTemperatures: [],
    } as never);

    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(200);
    expect(getSnapshotExportDataByTaskMock).toHaveBeenCalledWith("t1", "all");
    const payload = (await response.json()) as {
      data: { assignment: { id: string; status: string; taskStatusRaw: string } };
    };
    expect(payload.data.assignment.id).toBe("snapshot:t1");
    expect(payload.data.assignment.status).toBe("OPEN");
    expect(payload.data.assignment.taskStatusRaw).toBe("ENDED");
  });

  it("menolak snapshot Live Track bila FO belum selesai", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue(null);
    getSnapshotExportDataByTaskMock.mockResolvedValue({
      assignment: { id: "snapshot:t1", status: "OPEN", taskStatusRaw: "STARTED" },
      assignedName: null,
      assignedRoleLabel: null,
      stops: [],
      currentByStop: {},
      evidenceBySubmission: {},
      pointTemperatures: [],
    } as never);

    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(409);
  });

  it("mengembalikan data ekspor tanpa cache saat e-POD selesai", async () => {
    mockProfile(["tms.epod.view"]);
    getAssignmentByTaskMock.mockResolvedValue({
      assignment: { id: "a1", status: "COMPLETED" },
      stops: [],
      currentByStop: {},
    } as never);
    getAssignmentExportDataMock.mockResolvedValue({
      assignment: { id: "a1", status: "COMPLETED" },
      assignedName: "Andi",
      assignedRoleLabel: "Driver",
      stops: [],
      currentByStop: {},
      evidenceBySubmission: {},
      pointTemperatures: [
        {
          taskId: "t1",
          routeSequence: 2,
          pointName: "Toko A",
          temperatures: [18.9],
          measuredAt: "2026-09-22T03:15:00Z",
          arrivalActual: null,
          distanceMeters: 12.4,
          capturedAt: "2026-09-22T03:15:01Z",
        },
      ],
    } as never);

    const response = await exportEpod(new NextRequest("http://localhost/api/tms/epod/by-task/t1/export"), context);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getAssignmentExportDataMock).toHaveBeenCalledWith("a1", "all");
    const payload = (await response.json()) as {
      data: { assignedName: string | null; pointTemperatures: unknown[] };
    };
    expect(payload.data.assignedName).toBe("Andi");
    expect(payload.data.pointTemperatures).toHaveLength(1);
  });
});