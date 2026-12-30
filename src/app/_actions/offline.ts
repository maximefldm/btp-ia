import type { ActionState } from "@/lib/forms";
import * as appointments from "./appointments";
import * as billing from "./billing";
import * as connections from "./connections";
import * as core from "./core";
import * as crm from "./crm";
import * as documents from "./documents";
import * as finance from "./finance";
import * as followup from "./followup";
import * as insights from "./insights";
import * as messaging from "./messaging";
import * as notifications from "./notifications";
import * as photos from "./photos";
import * as planning from "./planning";
import * as prospects from "./prospects";
import * as signing from "./signing";
import * as simulations from "./simulations";
import * as stock from "./stock";
import * as support from "./support";
import * as tasks from "./tasks";
import * as team from "./team";
import * as time from "./time";
import * as trades from "./trades";
import * as twin from "./twin";

/**
 * Actions utilisables sans réseau, sous un nom qui ne change jamais : une saisie faite avant une mise en ligne
 * doit encore être comprise après. Un formulaire (`ActionForm`) relié à l'une d'elles passe tout seul par la file de l'appareil,
 * sans rien écrire dans la page. Pour en ajouter une : une ligne ici, et une ligne dans `EDITS` ou `WATCH`
 * (services/offline-replay.ts) si elle modifie une fiche qu'un collègue peut changer pendant ce temps.
 *
 * Absentes exprès, car elles demandent une réponse immédiate ou ne se défont pas : émettre une facture, encaisser par carte,
 * signer, supprimer un chantier, effacer des données, droits et comptes, branchements, IA, imports de fichiers de données.
 */
type FormAction = (prev: ActionState, fd: FormData) => Promise<ActionState>;
export const OFFLINE_FORMS: Record<string, [action: FormAction, label: string]> = {
  client_create: [core.createClientAction, "Nouveau client"],
  client_update: [core.updateClientAction, "Fiche client"],
  client_permission: [core.setClientPermissionAction, "Accord du client"],
  client_note: [crm.addClientNoteAction, "Échange avec le client"],
  client_note_delete: [crm.deleteClientNoteAction, "Échange supprimé"],
  opportunity_save: [crm.saveOpportunityAction, "Projet en discussion"],
  opportunity_move: [crm.moveOpportunityAction, "Étape du projet"],
  opportunity_delete: [crm.deleteOpportunityAction, "Projet supprimé"],

  site_create: [core.createSiteAction, "Nouveau chantier"],
  site_update: [core.updateSiteAction, "Fiche chantier"],
  site_shift: [core.shiftSiteAction, "Chantier décalé"],
  site_assign: [core.assignWorkersAction, "Équipe du chantier"],
  site_unassign: [core.unassignWorkerAction, "Personne retirée du chantier"],
  site_event: [core.addSiteEventAction, "Journal du chantier"],
  site_event_resolve: [core.resolveSiteEventAction, "Problème réglé"],

  task_create: [core.createTaskAction, "Nouvelle tâche"],
  task_state: [core.setTaskStatusAction, "État d'une tâche"],
  task_update: [tasks.updateTaskAction, "Tâche"],
  task_comment: [tasks.commentTaskAction, "Commentaire"],
  task_return: [tasks.returnTaskAction, "Tâche renvoyée"],
  task_attach: [tasks.attachToTaskAction, "Fichier joint à une tâche"],
  task_delete: [tasks.deleteTaskAction, "Tâche supprimée"],
  tasks_chain: [planning.chainTasksAction, "Tâches reliées"],
  appointment_create: [appointments.createAppointmentAction, "Rendez-vous"],
  appointment_delete: [appointments.deleteAppointmentAction, "Rendez-vous supprimé"],

  worker_create: [core.createWorkerAction, "Nouvel intervenant"],
  worker_update: [team.updateWorkerAction, "Fiche d'un intervenant"],
  absence_create: [core.createAbsenceAction, "Absence"],
  absence_update: [core.updateAbsenceAction, "Absence modifiée"],
  absence_decide: [core.decideAbsenceAction, "Réponse à une absence"],
  absence_seen: [core.acknowledgeSickAction, "Arrêt vu"],
  absence_proof: [core.sickProofAction, "Justificatif d'arrêt"],
  absence_delete: [core.deleteAbsenceAction, "Absence supprimée"],
  certification_save: [team.saveCertificationAction, "Habilitation"],
  certification_delete: [team.deleteCertificationAction, "Habilitation supprimée"],
  agency_save: [team.saveAgencyAction, "Établissement"],
  // Envoyés comme sur Terrain, avec l'heure de l'appui (`submitClock`).
  clock_in: [time.clockInAction, "Début de pointage"],
  clock_out: [time.clockOutAction, "Fin de pointage"],
  time_record: [time.recordTimeAction, "Heures"],
  time_confirm: [time.confirmTimeAction, "Heure de fin confirmée"],
  time_review: [time.reviewTimeAction, "Heures relues"],
  time_delete: [time.deleteTimeAction, "Pointage supprimé"],

  quote_create: [billing.createQuoteAction, "Nouveau devis"],
  quote_lines: [billing.updateQuoteLinesAction, "Lignes du devis"],
  quote_legal: [billing.quoteLegalAction, "Mentions du devis"],
  quote_deposit: [billing.quoteDepositAction, "Acompte du devis"],
  quote_extend: [billing.extendQuoteAction, "Validité du devis"],
  quote_send: [billing.sendQuoteAction, "Devis à envoyer"],
  quote_variant: [trades.createVariantAction, "Variante de devis"],
  quote_withdraw: [signing.withdrawQuoteAction, "Devis retiré"],
  template_save: [billing.saveTemplateAction, "Modèle de devis"],
  template_update: [billing.updateTemplateAction, "Modèle de devis"],
  price_save: [billing.savePriceAction, "Prix"],
  invoice_create: [billing.createInvoiceAction, "Brouillon de facture"],
  invoice_from_quote: [billing.invoiceFromQuoteAction, "Brouillon de facture"],
  invoice_send: [billing.sendInvoiceAction, "Facture à envoyer"],
  invoice_payment: [billing.paymentAction, "Paiement reçu"],
  expense_create: [billing.createExpenseAction, "Dépense"],
  receipt_save: [finance.saveReceiptAction, "Ticket"],
  takeoff_save: [trades.saveTakeoffAction, "Métré"],
  takeoff_delete: [trades.deleteTakeoffAction, "Métré supprimé"],
  scenario_save: [simulations.saveScenarioAction, "Scénario"],

  supplier_save: [stock.saveSupplierAction, "Fournisseur"],
  stock_save: [stock.saveStockItemAction, "Article"],
  stock_move: [stock.moveStockAction, "Mouvement de stock"],
  order_create: [stock.createPurchaseOrderAction, "Commande fournisseur"],
  order_state: [stock.purchaseOrderStatusAction, "État d'une commande"],
  order_receive: [stock.receivePurchaseOrderAction, "Livraison reçue"],
  order_date: [stock.setExpectedDateAction, "Date de livraison"],

  document_add: [documents.uploadDocumentsAction, "Document"],
  document_folder: [documents.createFolderAction, "Dossier"],
  document_update: [documents.updateDocumentAction, "Document"],
  document_comment: [documents.commentDocumentAction, "Commentaire"],
  document_version: [documents.addVersionAction, "Nouvelle version"],

  message_post: [messaging.postMessageAction, "Message"],
  message_voice: [(_, fd) => messaging.postVoiceMessageAction(fd), "Message vocal"],
  message_delete: [messaging.deleteMessageAction, "Message retiré"],
  message_group: [messaging.newConversationAction, "Nouvelle conversation"],
  message_topic: [messaging.createTopicAction, "Nouveau sujet"],
  message_members: [messaging.addMembersAction, "Personnes ajoutées au groupe"],
  inbox_reply: [connections.replyInboxAction, "Réponse à envoyer"],
  inbox_state: [connections.inboxStatusAction, "Message reçu traité"],

  prospect_create: [prospects.createProspectAction, "Nouveau prospect"],
  prospect_update: [prospects.updateProspectAction, "Fiche prospect"],
  prospect_state: [prospects.setProspectStatusAction, "Étape du prospect"],
  prospect_touch: [prospects.logTouchAction, "Échange avec un prospect"],
  prospect_convert: [prospects.convertProspectAction, "Prospect devenu client"],
  prospect_delete: [prospects.deleteProspectAction, "Prospect supprimé"],

  defect_note: [trades.createDefectAction, "Défaut"],
  defect_state: [trades.decideDefectAction, "Défaut"],
  defect_repair: [trades.planRepairAction, "Reprise prévue"],
  defect_place: [trades.placeDefectAction, "Défaut placé sur le plan"],
  estimate_decide: [trades.decideEstimateAction, "Avancement"],
  zone_delete: [followup.deleteZoneAction, "Endroit supprimé"],
  zone_photos: [followup.setZonePhotosAction, "Photos rangées"],
  waste_proof: [followup.wasteProofAction, "Bordereau de déchets"],
  offer_add: [followup.addOfferAction, "Offre d'un fournisseur"],
  handover_save: [followup.saveHandoverAction, "Dossier de fin de chantier"],
  handover_choice: [followup.handoverChoiceAction, "Dossier de fin de chantier"],
  equipment_delete: [followup.deleteEquipmentAction, "Équipement supprimé"],
  dispute_create: [followup.createDisputeAction, "Litige"],
  dispute_items: [followup.addDisputeItemsAction, "Éléments du litige"],
  dispute_piece: [followup.addDisputePieceAction, "Pièce du litige"],
  dispute_item_remove: [followup.removeDisputeItemAction, "Élément retiré du litige"],
  dispute_state: [followup.disputeStatusAction, "État du litige"],
  lesson_remove: [insights.removeLessonAction, "Expérience retirée"],
  building_save: [twin.saveBuildingAction, "Bâtiment"],
  building_event_delete: [twin.deleteBuildingEventAction, "Passeport du bâtiment"],
  building_equipment_remove: [twin.removeBuildingEquipmentAction, "Équipement retiré"],
  preferences_save: [notifications.savePreferencesAction, "Notifications"],
  ticket_create: [support.createTicketAction, "Demande à l'équipe BTP IA"],
  ticket_reply: [support.replyTicketAction, "Réponse à l'équipe BTP IA"],
};

/** Gestes hors formulaire : glisser une tâche, ranger des photos, enregistrer un plan. */
type Call = (...args: never[]) => Promise<ActionState | { error?: string; ok?: string }>;
export const OFFLINE_CALLS: Record<string, Call> = {
  task_move: core.moveTaskAction,
  task_place: planning.placeTaskAction,
  task_plan: planning.savePlanTaskAction,
  photos_delete: photos.deletePhotosAction,
  photos_client: photos.showToClientAction,
  photos_place: photos.movePhotosAction,
  photo_caption: photos.captionPhotoAction,
  message_react: messaging.reactAction,
  drawing_save: trades.saveDrawingAction,
};

let names: Map<unknown, string> | undefined;
/** Nom d'une action reliée à un formulaire, s'il peut attendre le réseau. */
export function offlineName(action: unknown): string | undefined {
  names ??= new Map(Object.entries(OFFLINE_FORMS).map(([n, [a]]) => [a, n]));
  return names.get(action);
}
