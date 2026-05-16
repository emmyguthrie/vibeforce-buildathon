/**
 * @description Apex controller for the Lead Routing dashboard LWC.
 */
public with sharing class LeadRoutingController {
    private static final String ROUTED_STATUS = 'Routed';

    /**
     * @description Returns routed leads for initial wire load.
     * @return List of routed Lead records (max 50).
     */
    @AuraEnabled(cacheable=true)
    public static List<Lead> getRoutedLeads() {
        return queryRoutedLeads();
    }

    /**
     * @description Returns routed leads after manual refresh.
     * @return List of routed Lead records (max 50).
     */
    @AuraEnabled
    public static List<Lead> refreshLeads() {
        return queryRoutedLeads();
    }

    private static List<Lead> queryRoutedLeads() {
        return [
            SELECT Id, Name, Company, Routing_Region__c, Routing_Status__c, Phone
            FROM Lead
            WHERE Routing_Status__c = :ROUTED_STATUS
            WITH SECURITY_ENFORCED
            ORDER BY CreatedDate DESC
            LIMIT 50
        ];
    }
}
