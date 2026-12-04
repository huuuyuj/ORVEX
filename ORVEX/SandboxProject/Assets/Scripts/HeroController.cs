using ORVEX;

public class HeroController : OrvexBehaviour
{
    public float MoveSpeed = 5.5f;
    public float SpinSpeed = 45.0f;

    public override void OnStart()
    {
        Debug.Log("HeroController initialized at runtime.");
    }

    public override void OnUpdate(float dt)
    {
        float forward = 0.0f;
        float strafe = 0.0f;
        if (Input.GetKey("W")) forward -= 1.0f;
        if (Input.GetKey("S")) forward += 1.0f;
        if (Input.GetKey("A")) strafe -= 1.0f;
        if (Input.GetKey("D")) strafe += 1.0f;

        if (Mathf.Abs(forward) > 0.01f || Mathf.Abs(strafe) > 0.01f)
        {
            Transform.Translate(strafe * MoveSpeed * dt, 0.0f, forward * MoveSpeed * dt);
        }

        Transform.Rotate(0.0f, SpinSpeed * dt, 0.0f);
    }

    public override void OnCollisionEnter(string otherName)
    {
        Debug.Log("HeroController collided with: " + otherName);
    }
}
