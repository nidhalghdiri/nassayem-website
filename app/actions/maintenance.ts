"use server";

import prisma from "@/lib/prisma";
import { EquipmentStatus, EquipmentVisitStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getCurrentAdminUser } from "@/lib/adminAuth";
import { EQUIPMENT_LIST_ROLES } from "@/lib/maintenance/roles";

/** Anyone who works with Tasks can open the scan page. */
const SCAN_ROLES = [...EQUIPMENT_LIST_ROLES, "RECEPTIONIST", "HOUSEKEEPING"];

async function requireRole(roles: string[]): Promise<void> {
  const user = await getCurrentAdminUser();
  if (!user || !roles.includes(user.role)) throw new Error("Forbidden");
}

export async function getEquipments() {
  await requireRole(EQUIPMENT_LIST_ROLES);
  return await prisma.equipment.findMany({
    include: {
      building: true,
      type: true,
      visits: {
        orderBy: { visitDate: "desc" },
        take: 1,
      },
      _count: {
        select: { visits: true },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function getEquipmentById(id: string) {
  await requireRole(EQUIPMENT_LIST_ROLES);
  return await prisma.equipment.findUnique({
    where: { id },
    include: {
      building: true,
      type: true,
      visits: {
        include: { technician: true },
        orderBy: { visitDate: "desc" },
      },
    },
  });
}

export async function getEquipmentByQrCode(qrCode: string) {
  await requireRole(SCAN_ROLES);
  return await prisma.equipment.findUnique({
    where: { qrCode },
    include: {
      building: true,
      type: true,
    },
  });
}

export async function getEquipmentTypes() {
  await requireRole(EQUIPMENT_LIST_ROLES);
  return await prisma.equipmentType.findMany({
    orderBy: { nameAr: "asc" }
  });
}

export async function createEquipmentType(data: { nameAr: string; nameEn?: string }) {
  await requireRole(EQUIPMENT_LIST_ROLES);
  const t = await prisma.equipmentType.create({
    data: {
      nameAr: data.nameAr,
      nameEn: data.nameEn
    }
  });
  revalidatePath("/[locale]/admin/maintenance/equipment");
  return t;
}

export async function logMaintenanceVisit(data: {
  equipmentId: string;
  technicianId: string;
  issueDescription: string;
  actionTaken: string;
  status: EquipmentVisitStatus;
}) {
  await requireRole(SCAN_ROLES);
  const visit = await prisma.equipmentVisit.create({
    data: {
      equipmentId: data.equipmentId,
      technicianId: data.technicianId,
      issueDescription: data.issueDescription,
      actionTaken: data.actionTaken,
      status: data.status,
      visitDate: new Date(),
    },
  });

  // Update equipment status based on visit status
  let newEqStatus: EquipmentStatus = "GOOD";
  if (data.status === "NEEDS_PARTS" || data.status === "UNRESOLVED") {
    newEqStatus = "NEEDS_REPAIR";
  }

  await prisma.equipment.update({
    where: { id: data.equipmentId },
    data: { status: newEqStatus },
  });

  revalidatePath("/[locale]/admin/maintenance/equipment");
  revalidatePath(`/[locale]/admin/maintenance/equipment/${data.equipmentId}`);

  return visit;
}

export async function createEquipment(data: {
  qrCode: string;
  buildingId: string;
  unitNumber?: string;
  typeId: string;
  brandModel: string;
}) {
  await requireRole(EQUIPMENT_LIST_ROLES);
  const equipment = await prisma.equipment.create({
    data: {
      qrCode: data.qrCode,
      buildingId: data.buildingId,
      unitNumber: data.unitNumber,
      typeId: data.typeId,
      brandModel: data.brandModel,
      status: "GOOD",
    },
  });

  revalidatePath("/[locale]/admin/maintenance/equipment");
  return equipment;
}

export async function updateEquipment(id: string, data: {
  qrCode?: string;
  buildingId?: string;
  unitNumber?: string | null;
  typeId?: string;
  brandModel?: string;
  status?: EquipmentStatus;
}) {
  await requireRole(EQUIPMENT_LIST_ROLES);
  const equipment = await prisma.equipment.update({
    where: { id },
    data,
  });

  revalidatePath("/[locale]/admin/maintenance/equipment");
  revalidatePath(`/[locale]/admin/maintenance/equipment/${id}`);
  return equipment;
}
