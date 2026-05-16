/**
 * @description Seeds demo Lead records for the Lead Routing buildathon exercise.
 */
public with sharing class LeadRoutingSeed {
  /**
   * @description Deletes existing leads and inserts six routed demo leads.
   */
  public static void seedDemoLeads() {
    deleteExistingLeads();
    insert buildDemoLeads();
  }

  private static void deleteExistingLeads() {
    List<Lead> existingLeads = [
      SELECT Id
      FROM Lead
      WITH USER_MODE
      LIMIT 50000
    ];
    if (existingLeads.isEmpty()) {
      return;
    }
    Database.delete(existingLeads, false, AccessLevel.USER_MODE);
  }

  private static List<Lead> buildDemoLeads() {
    List<Lead> demoLeads = new List<Lead>{
      demoLead('Sarah', 'Johnson', 'TechCorp NY'),
      demoLead('Marcus', 'Williams', 'Midwest Solutions'),
      demoLead('Elena', 'Rodriguez', 'Pacific Ventures'),
      demoLead('James', 'Chen', 'Global Partners'),
      demoLead('Priya', 'Patel', 'East Coast Media'),
      demoLead('David', 'Kim', 'Central Tech Hub')
    };
    demoLeads[0].Routing_Region__c = 'USA_East';
    demoLeads[1].Routing_Region__c = 'USA_Central';
    demoLeads[2].Routing_Region__c = 'USA_West';
    demoLeads[3].Routing_Region__c = 'International';
    demoLeads[4].Routing_Region__c = 'USA_East';
    demoLeads[5].Routing_Region__c = 'USA_Central';
    return demoLeads;
  }

  private static Lead demoLead(String firstName, String lastName, String company) {
    return new Lead(
      FirstName = firstName,
      LastName = lastName,
      Company = company,
      Status = 'Open - Not Contacted',
      LeadSource = 'Web'
    );
  }
}
