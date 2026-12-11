using ORVEX;

public class TriggerBeacon : OrvexBehaviour
{
    public override void OnStart()
    {
        Debug.Log("TriggerBeacon sentinel armed.");
    }

    public override void OnUpdate(float dt)
    {
        float pulse = Mathf.Sin(Time.ElapsedTime * 2.4f) * 0.25f * dt;
        Transform.Rotate(0.0f, 62.0f * dt, 0.0f);
        Transform.Translate(0.0f, pulse, 0.0f);
    }

    public override void OnTriggerEnter(string otherName)
    {
        EventBus.Emit("BeaconActivated", otherName);
        Debug.Log("TriggerBeacon activated by: " + otherName);
    }
}
