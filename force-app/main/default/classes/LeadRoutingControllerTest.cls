/**
 * @description Tests for LeadRoutingController.
 */
@IsTest
private class LeadRoutingControllerTest {
    @IsTest
    static void getRoutedLeads_returnsRoutedLeadOnly() {
        insert new List<Lead>{
            buildLead('Routed', 'USA_East'),
            buildLead('Unassigned', null)
        };

        Test.startTest();
        List<Lead> results = LeadRoutingController.getRoutedLeads();
        Test.stopTest();

        System.assertEquals(1, results.size(), 'Expected one routed lead');
        System.assertEquals('Routed', results[0].Routing_Status__c);
    }

    @IsTest
    static void refreshLeads_returnsRoutedLeadOnly() {
        insert new List<Lead>{
            buildLead('Routed', 'USA_Central'),
            buildLead('Unassigned', null)
        };

        Test.startTest();
        List<Lead> results = LeadRoutingController.refreshLeads();
        Test.stopTest();

        System.assertEquals(1, results.size(), 'Expected one routed lead');
        System.assertEquals('Routed', results[0].Routing_Status__c);
    }

    private static Lead buildLead(String routingStatus, String routingRegion) {
        Lead leadRecord = new Lead(
            LastName = 'Test',
            Company = 'Test Co',
            Status = 'Open - Not Contacted'
        );
        leadRecord.Routing_Status__c = routingStatus;
        leadRecord.Routing_Region__c = routingRegion;
        return leadRecord;
    }
}
